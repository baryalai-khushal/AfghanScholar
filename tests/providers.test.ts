import assert from "node:assert/strict";
import { test } from "node:test";
import { AppError } from "../src/server/errors";
import { buildProviders } from "../src/server/providers/adapters";
import { ProviderTransport } from "../src/server/providers/transport";
import { confirmDeposit } from "../src/server/papers/doi";

const paperId = "a".repeat(40);
const open = { id: "https://openalex.org/W42", title: "Paper fixture", doi: "https://doi.org/10.1234/Example",
  publication_date: "2024-02-29", cited_by_count: 0, abstract_inverted_index: { "A": [0], "test.": [1] },
  primary_location: { license_url: "https://creativecommons.org/licenses/by/4.0/", landing_page_url: "https://journal.example/item",
    pdf_url: "https://restricted.example/file.pdf", is_oa: true, source: { display_name: "Test journal" } },
  authorships: [{ author: { id: "https://openalex.org/A2", display_name: "Example Author", orcid: "0000-0002-1825-0097" },
    institutions: [{ display_name: "Example Institution", ror: "https://ror.org/03yrm5c26" }] }],
  referenced_works: ["https://openalex.org/W31", "https://openalex.org/W31"],
};
const cross = { DOI: "10.1234/Example", title: ["Crossref title"], published: { "date-parts": [[2023, 3]] },
  author: [{ given: "Example", family: "Author", affiliation: [{ name: "Example University" }] }],
  type: "journal-article", "container-title": ["Example Journal"], abstract: "<jats:p>Test &amp; verification.</jats:p>",
  license: [{ "content-version": "vor", URL: "http://creativecommons.org/licenses/by/4.0/", start: { timestamp: 0 } }],
  reference: [{ DOI: "10.1234/reference" }], "is-referenced-by-count": 7,
};
const semantic = { paperId, title: "Semantic fixture", externalIds: { DOI: "10.1234/example" },
  authors: [{ authorId: "919", name: "Example Author" }], citationCount: 2, abstract: "Restricted abstract.",
  references: [{ paperId: "b".repeat(40), externalIds: { DOI: "10.1234/reference" } }],
};
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
const rejected = (code: string) => (error: unknown) => error instanceof AppError && error.code === code;

test("OpenAlex searches and retrieves real fields without assuming PDF access", async () => {
  let useLicense = true;
  const provider = buildProviders({ openalexKey: "mock" }, () => new ProviderTransport(async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://api.openalex.org");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer mock");
    assert.equal(init?.redirect, "error");
    if (url.pathname === "/works") {
      assert.equal(url.searchParams.get("search"), "irrigation canals");
      return json({ results: [{ id: "W2" }, open] });
    }
    assert.match(url.pathname, /^\/works\/(W42|doi:10\.1234%2Fexample)$/i);
    return json(useLicense ? open : { ...open, primary_location: { is_oa: true }, cited_by_count: null });
  }, 0)).openalex;
  const results = await provider.search("irrigation canals", 3);
  assert.equal(results.data.length, 1);
  const work = (await provider.get("https://openalex.org/W42")).data;
  assert.equal(work.id, "W42");
  assert.equal(work.abstract, "A test.");
  assert.equal(work.citationCount, 0);
  assert.equal(work.day, 29);
  assert.equal(work.authors[0].orcid, "0000-0002-1825-0097");
  assert.equal(work.authors[0].affiliations[0].ror, "03yrm5c26");
  assert.deepEqual(work.references, [{ id: "W31" }]);
  assert.ok(!JSON.stringify(work).includes("file.pdf"));
  useLicense = false;
  const unlicensed = (await provider.get("10.1234/example")).data;
  assert.ok(unlicensed.abstractAvailable);
  assert.equal(unlicensed.abstract, undefined);
  assert.equal(unlicensed.citationCount, undefined);
});

test("Crossref uses bibliographic search, DOI lookup and licensed abstract text", async () => {
  const provider = buildProviders({ crossrefEmail: "contact@example.org" }, () => new ProviderTransport(async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://api.crossref.org");
    assert.equal(url.searchParams.get("mailto"), "contact@example.org");
    assert.match(new Headers(init?.headers).get("User-Agent") ?? "", /contact@example.org/);
    if (url.searchParams.has("filter")) {
      assert.equal(url.searchParams.get("filter"), "updates:10.1234/example,update-type:retraction");
      return json({ message: { "total-results": 0 } });
    }
    if (url.pathname === "/works") {
      assert.equal(url.searchParams.get("query.bibliographic"), "fixture");
      return json({ message: { items: [cross, { ...cross, DOI: "10.1234/no-license", license: [] }] } });
    }
    assert.equal(url.pathname, "/works/10.1234%2Fexample");
    return json({ message: cross });
  }, 0)).crossref;
  const { data: [licensed, unlicensed] } = await provider.search("fixture", 5);
  assert.equal(licensed.abstract, "Test & verification.");
  assert.equal(unlicensed.abstract, undefined);
  assert.equal(licensed.authors[0].affiliations[0].name, "Example University");
  assert.equal(licensed.citationCount, 7);
  assert.equal((await provider.get("https://doi.org/10.1234/Example")).data.references[0].doi, "10.1234/reference");
});

test("Semantic Scholar needs authorization and separates author profile affiliation from publication affiliation", async () => {
  const transport = () => new ProviderTransport(async (input, init) => {
    const url = new URL(String(input));
    assert.equal(new Headers(init?.headers).get("x-api-key"), "mock");
    if (url.pathname.endsWith("/search")) return json({ data: [semantic] });
    if (url.pathname.endsWith("/batch")) {
      assert.equal(init?.method, "POST");
      assert.deepEqual(JSON.parse(String(init.body)), { ids: ["919"] });
      return json([{ authorId: "919", affiliations: ["Example Institute"] }, null]);
    }
    return json(semantic);
  }, 0);
  const disabled = buildProviders({ semanticKey: "mock" }, transport)["semantic-scholar"];
  await assert.rejects(async () => disabled.search("test", 5), rejected("PROVIDER_DISABLED"));
  const provider = buildProviders({ semanticKey: "mock", semanticAuthorized: true }, transport)["semantic-scholar"];
  assert.equal((await provider.search("test", 5)).data[0].citationCount, 2);
  const { data } = await provider.get(paperId);
  assert.equal(data.authors[0].affiliations[0].scope, "author-profile");
  assert.equal(data.abstract, undefined);
  assert.match(data.originalUrl ?? "", /utm_source=api/);
  assert.equal(data.doi, "10.1234/example");
});

test("provider transport caches, coalesces, retries and enforces cooldowns", async () => {
  const url = new URL("https://test.example/paper");
  let calls = 0;
  const transport = new ProviderTransport(async () => { calls++; return json({ ready: true }); }, 0);
  const map = (data: unknown) => data;
  await Promise.all([transport.request(url, map), transport.request(url, map)]);
  await transport.request(url, map);
  assert.equal(calls, 1);

  let mode = "ready";
  const fallback = new ProviderTransport(async () => {
    calls++;
    if (mode === "network") throw new TypeError("mock outage");
    if (mode === "rate") return new Response(null, { status: 429, headers: { "Retry-After": "20" } });
    return json({ ready: true });
  }, 0, -1, 3000);
  await fallback.request(url, map);
  mode = "network";
  assert.equal((await fallback.request(url, map)).stale, true);
  assert.equal(calls, 4);
  mode = "rate";
  assert.equal((await fallback.request(url, map)).stale, true);
  await assert.rejects(() => fallback.request(new URL("https://test.example/new"), map), rejected("PROVIDER_RATE_LIMIT"));
  assert.equal(calls, 5);
  const shortLimit = new ProviderTransport(async () => ++calls === 6 ?
    new Response(null, { status: 429, headers: { "Retry-After": "0" } }) : json({ ready: true }), 0);
  assert.equal((await shortLimit.request(url, map)).stale, false);
  assert.equal(calls, 7);
});

test("DataCite reconciles before sending and requires a confirmed findable DOI", async () => {
  const doi = "10.1234/example", url = "https://afghanscholar.test/en/works/paper";
  const returned = json({ data: { id: doi, attributes: { url, state: "findable" } } });
  const payload = { data: { attributes: { doi, url, event: "publish" } } };
  const requests: string[] = [];
  await confirmDeposit("https://api.test.datacite.org", "mock", doi, payload, url, async (input, init) => {
    assert.equal(new Headers(init?.headers).get("Authorization"), "Basic mock");
    requests.push(String(input));
    if (init?.method === "POST") { assert.deepEqual(JSON.parse(String(init.body)), payload); return returned; }
    return new Response(null, { status: 404 });
  });
  assert.deepEqual(requests, ["https://api.test.datacite.org/dois/10.1234/example", "https://api.test.datacite.org/dois"]);
  await assert.rejects(() => confirmDeposit("https://api.test.datacite.org", "mock", doi, payload, url, async () =>
    json({ data: { id: doi, attributes: { url, state: "draft" } } })), rejected("DOI_REGISTRAR_CONFLICT"));
});
