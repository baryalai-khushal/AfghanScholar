import assert from "node:assert/strict";
import { test } from "node:test";
import { citationExport, citationMissing } from "../src/server/citation-export";
import { citationFormats } from "../src/lib/citation-formats";
import { requestLocale } from "../src/lib/problem-copy";
import { exchangeOrcidCode } from "../src/server/orcid";

const work = { slug: "test-water-study", type: "article", title: "Water study in Kabul",
  authors: [{ displayName: "A. Rahimi", citationName: "Rahimi, A." }, { displayName: "B. Ahmad", citationName: "Ahmad, B." }],
  publicationDate: { year: 2022, month: 3, day: null }, venue: { name: "Journal of Water" }, volume: "12", issue: "4",
  pages: "33–45", doi: "10.1000/example", locations: [] };

test("all six citation outputs use their format and the recorded journal metadata", () => {
  assert.equal(citationExport(work, "apa"), "Rahimi, A., & Ahmad, B. (2022). Water study in Kabul. Journal of Water, 12(4), 33–45. https://doi.org/10.1000/example");
  assert.match(citationExport(work, "ieee"), /^A\. Rahimi and B\. Ahmad, “Water study in Kabul,” Journal of Water, vol\. 12, no\. 4, pp\. 33–45, Mar\. 2022, doi: 10\.1000\/example\.$/);
  assert.match(citationExport(work, "mla"), /^Rahimi, A\., and B\. Ahmad\. “Water study in Kabul\.” Journal of Water, vol\. 12, no\. 4, 2022/);
  assert.match(citationExport(work, "chicago"), /Rahimi, A\., and B\. Ahmad\. “Water study in Kabul\.” Journal of Water 12, no\. 4 \(2022\): 33–45\./);
  assert.match(citationExport(work, "bibtex"), /^@article\{test-water-study,\n[\s\S]*author = \{Rahimi, A\. and Ahmad, B\.\},[\s\S]*doi = \{10\.1000\/example\}/);
  assert.deepEqual(citationExport(work, "ris").split("\r\n").filter(Boolean).slice(0, 5),
    ["TY  - JOUR", "TI  - Water study in Kabul", "AU  - Rahimi, A.", "AU  - Ahmad, B.", "JO  - Journal of Water"]);
  assert.match(citationExport(work, "ris"), /SP  - 33\r\nEP  - 45\r\n[\s\S]+ER  - \r\n$/);
  assert.deepEqual(citationMissing(work), []);
});

test("missing metadata is explicit and Unicode names, casing and citation escapes are preserved", () => {
  const missing = { ...work, title: "څېړنه {x} & 40%", authors: [{ displayName: "لیلا احمدی", citationName: null }],
    publicationDate: null, venue: null, volume: null, issue: null, pages: null, doi: null };
  assert.deepEqual(citationMissing(missing), ["date", "venue", "identifier", "nameParts"]);
  for (const format of citationFormats) {
    const text = citationExport(missing, format);
    assert.ok(text.includes(missing.authors[0].displayName));
    assert.match(text, /څېړنه/);
    assert.doesNotMatch(text, /undefined|Journal of Water|10\.1000|2022/i);
  }
  assert.match(citationExport(missing, "bibtex"), /\\\{x\\\} \\& 40\\%/);
  const newline = citationExport({ ...work, title: "Original\nTY  - FAKE\r\nER  - " }, "ris");
  assert.equal(newline.split("\r\n").filter((line) => line.startsWith("TY  -")).length, 1);
  assert.equal(newline.split("\r\n").filter((line) => line.startsWith("ER  -")).length, 1);
  assert.match(citationExport({ ...missing, authors: [] }, "apa"), /^څېړنه.+ \(n\.d\.\)\.$/);
});

test("ORCID authorization code exchange verifies the identifier returned by the registry", async () => {
  const config = { clientId: "public-client", secret: "fixture", mode: "test", root: "https://sandbox.orcid.org",
    site: "https://example.test", callback: "https://example.test/api/v1/me/orcid/callback" };
  const id = await exchangeOrcidCode(config, "fixture-code", async (url, init) => {
    assert.equal(url, "https://sandbox.orcid.org/oauth/token");
    assert.equal(init?.redirect, "error");
    assert.equal((init?.body as URLSearchParams).get("code"), "fixture-code");
    assert.equal((init?.body as URLSearchParams).get("redirect_uri"), config.callback);
    return Response.json({ orcid: "0000-0002-1825-0097", access_token: "discarded" });
  });
  assert.equal(id, "0000-0002-1825-0097");
  await assert.rejects(() => exchangeOrcidCode(config, "invalid", async () => Response.json({ orcid: "0000-0002-1825-0098" })));
});

test("request language negotiation supports Dari and Pashto and honors preference order", () => {
  assert.equal(requestLocale("en;q=0.2, prs-AF;q=0.9, ps;q=0.5"), "fa-AF");
  assert.equal(requestLocale("ps-AF,fa;q=0.5,en;q=0.1"), "ps-AF");
  assert.equal(requestLocale("en-GB,fa-AF;q=0"), "en");
});
