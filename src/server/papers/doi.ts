import { z } from "zod";
import { Prisma } from "../../generated/prisma/client";
import type { Database } from "../db";
import { AppError, invalid, missing } from "../errors";
import { requirePermission, type Actor } from "../identity";
import { check, uuid } from "../validation";

const failed = () => new AppError(503, "DOI_REGISTRAR_UNAVAILABLE", "The registrar did not confirm registration. The same DOI can be retried.");
const mismatch = () => new AppError(409, "DOI_REGISTRAR_CONFLICT", "The registrar record needs manual reconciliation.");
const registration = z.object({ data: z.object({ id: z.string(), attributes: z.object({ state: z.string(), url: z.string() }) }) });

export async function confirmDeposit(base: string, credentials: string, doi: string, payload: object, url: string, send: typeof fetch = fetch) {
  async function request(path: string, init?: RequestInit) {
    try {
      return await send(base + path, { ...init, redirect: "error", signal: AbortSignal.timeout(10000), headers: {
        Authorization: "Basic " + credentials, Accept: "application/vnd.api+json", "Content-Type": "application/vnd.api+json",
      } });
    } catch { throw failed(); }
  }
  let response = await request("/dois/" + doi.split("/").map(encodeURIComponent).join("/"));
  if (response.status === 404) {
    await response.body?.cancel();
    response = await request("/dois", { method: "POST", body: JSON.stringify(payload) });
  }
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 409 || response.status === 422) throw mismatch();
    throw failed();
  }
  const result = registration.safeParse(await response.json().catch(() => null));
  if (!result.success) throw failed();
  const { id, attributes } = result.data.data;
  if (id.toLowerCase() !== doi || attributes.url !== url || attributes.state !== "findable") throw mismatch();
}

export async function registerPaperDoi(db: Database, actor: Actor, rawId: string, send?: typeof fetch) {
  const id = check(uuid, rawId);
  await requirePermission(db, actor, "CATALOG_PUBLISH", undefined, true);
  const { DATACITE_MODE: mode, DATACITE_REPOSITORY: repository, DATACITE_PASSWORD: password,
    DATACITE_PREFIX: prefix, DATACITE_PUBLISHER: publisher, APP_ORIGIN: origin } = process.env;
  const site = z.url({ protocol: /^https$/ }).safeParse(origin);
  if ((mode !== "test" && mode !== "production") || !repository || !password ||
      !prefix || !/^10\.\d{4,9}$/.test(prefix) || !publisher?.trim() || !site.success) {
    throw new AppError(503, "DOI_REGISTRAR_DISABLED", "DOI registration requires a configured DataCite repository.");
  }
  const doi = prefix + "/afghanscholar." + id.toLowerCase();
  const reserved = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM works WHERE id = ${id}::uuid FOR UPDATE`;
    const work = await tx.work.findFirst({ where: { id, status: "PUBLISHED", revisions: { some: { status: "APPROVED", baseVersion: null } },
      sourceRecords: { every: { source: { kind: "MANUAL" } } } }, select: {
      slug: true, title: true, publicationYear: true, type: true,
      authors: { orderBy: { position: "asc" }, select: { byline: true } },
      identifiers: { where: { scheme: "doi" }, select: { normalizedValue: true } }, doiDeposit: true,
    } });
    if (!work) throw missing();
    if (work.doiDeposit && (work.doiDeposit.licenseMode !== mode || work.doiDeposit.doi !== doi)) throw mismatch();
    if (work.doiDeposit?.status === "REGISTERED") return work.doiDeposit;
    if (work.identifiers.length) throw invalid("This paper already has a DOI.");
    if (!work.publicationYear || !work.authors.length) throw invalid("A publication year and author are required.");
    const url = new URL("/en/works/" + work.slug, site.data).href;
    const resourceTypes: Record<string, string> = { ARTICLE: "JournalArticle", CONFERENCE_PAPER: "ConferencePaper",
      PREPRINT: "Preprint", BOOK: "Book", CHAPTER: "BookChapter", THESIS: "Dissertation", DISSERTATION: "Dissertation", DATASET: "Dataset", REPORT: "Report" };
    const metadata = { data: { type: "dois", attributes: { doi, event: "publish", url, titles: [{ title: work.title }],
      creators: work.authors.map(({ byline }) => ({ name: byline })), publisher,
      publicationYear: work.publicationYear, types: { resourceTypeGeneral: resourceTypes[work.type] ?? "Text" } } } };
    const deposit = work.doiDeposit ?? await tx.doiDeposit.create({ data: { workId: id, licenseMode: mode, doi, metadata } });
    const claimed = await tx.doiDeposit.updateMany({
      where: { workId: id, OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }] },
      data: { leaseUntil: new Date(Date.now() + 60000) },
    });
    if (!claimed.count) throw new AppError(409, "DOI_REGISTRATION_IN_PROGRESS", "DOI registration is already in progress.");
    return deposit;
  });
  if (reserved.status === "REGISTERED") return { doi, mode, status: reserved.status };
  try {
    const payload = reserved.metadata as { data: { attributes: { url: string } } };
    await confirmDeposit(mode === "test" ? "https://api.test.datacite.org" : "https://api.datacite.org",
      Buffer.from(repository + ":" + password).toString("base64"), doi, payload, payload.data.attributes.url, send);
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM works WHERE id = ${id}::uuid FOR UPDATE`;
      const work = await tx.work.findUniqueOrThrow({ where: { id }, select: { status: true } });
      if (work.status !== "PUBLISHED") throw mismatch();
      if (mode === "production") {
        await tx.workIdentifier.create({ data: { workId: id, scheme: "doi", displayValue: doi, normalizedValue: doi } });
        await tx.work.update({ where: { id }, data: { version: { increment: 1 } } });
        await tx.$executeRaw`SELECT afghan_refresh_work_search(${id}::uuid)`;
      }
      await tx.doiDeposit.update({ where: { workId: id }, data: { status: "REGISTERED", leaseUntil: null } });
      await tx.auditEvent.create({ data: { actorId: actor.userId, targetId: id, action: "work.doi.registered", reason: mode } });
    });
    return { doi, mode, status: "REGISTERED" };
  } catch (error) {
    await db.doiDeposit.updateMany({ where: { workId: id, status: "PENDING" }, data: { leaseUntil: null } });
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw mismatch();
    throw error;
  }
}
