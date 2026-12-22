import test from "node:test";
import assert from "node:assert/strict";
import { parseBundHtml } from "../src/sources/bund.js";
import { buildTedQuery, parseTedNotices } from "../src/sources/ted.js";
import { iso2ToIso3, iso3ToIso2, matchesTenderFilters, normalizeDate } from "../src/utils.js";

test("TED query builder and notice parser extract normalized DACH tender records", () => {
  const query = buildTedQuery({
    countries: ["DE", "AT", "CH"],
    onlyOpenTenders: true,
    sinceDate: "2026-12-01",
  });
  assert.match(query, /buyer-country IN \(DEU AUT CHE\)/);
  assert.match(query, /notice-type IN \(cn-standard cn-social cn-desg\)/);
  assert.match(query, /publication-date >= 20261201/);

  const parsed = parseTedNotices(
    [
      {
        "publication-number": "890361-2026",
        "publication-date": "2026-12-22+01:00",
        "notice-type": "cn-standard",
        "notice-title": { eng: "Germany – IT consulting – Cloud Platform Modernization" },
        "buyer-name": { deu: ["Berliner Verkehrsbetriebe"] },
        "buyer-country": ["DEU"],
        "buyer-city": { mul: ["Berlin"] },
        "classification-cpv": ["72200000", "72200000", "72260000"],
        "deadline-receipt-tender-date-lot": ["2027-01-20+01:00"],
        "estimated-value-glo": 450000,
        "estimated-value-cur-glo": "EUR",
      },
    ],
    "2026-12-22T18:00:00.000Z"
  );

  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].country, "DE");
  assert.equal(parsed[0].publishedAt, "2026-12-22");
  assert.equal(parsed[0].deadlineAt, "2027-01-20");
  assert.deepEqual(parsed[0].cpvCodes, ["72200000", "72260000"]);
  assert.equal(parsed[0].estimatedValue, 450000);
  assert.equal(parsed[0].contentHash.length, 64);
});

test("Bund.de HTML parser extracts structured German tender fields cleanly", () => {
  const sampleHtml = `
    <div class="results-list__item">
      <div class="results-list__content">
        <h3 class="results-list__title">
          <a href="/ausschreibungen/ausschreibungen-detail?tx_tenders_tenders%5BtenderUid%5D=38182">Cloud Security Audit 2027</a>
        </h3>
        <p class="results-list__meta results-list__meta--provider">Bundesamt für Testbeschaffung</p>
        <ul class="results-list__meta-list">
          <li class="results-list__meta"><span class="results-list__meta-label">Leistung:</span> Dienstleistung</li>
          <li class="results-list__meta"><span class="results-list__meta-label">Vergabeart:</span> UVgO</li>
          <li class="results-list__meta"><span class="results-list__meta-label">Ort:</span> 60311 Frankfurt am Main</li>
        </ul>
      </div>
      <div class="results-list__aside">
        <span class="results-list__deadline"><span class="results-list__meta-label">Angebotsfrist:</span> 15.01.2027</span>
        <span class="results-list__publication-date"><span class="results-list__meta-label">Veröffentlichungsdatum:</span> 22.12.2026</span>
      </div>
    </div>
  `;

  const tenders = parseBundHtml(sampleHtml, "2026-12-22T18:00:00.000Z");
  assert.equal(tenders.length, 1);
  assert.equal(tenders[0].externalRef, "bund-38182");
  assert.equal(tenders[0].country, "DE");
  assert.equal(tenders[0].regionOrCity, "60311 Frankfurt am Main");
  assert.equal(tenders[0].serviceCategory, "Dienstleistung");
  assert.equal(tenders[0].noticeType, "UVgO");
  assert.equal(tenders[0].publishedAt, "2026-12-22");
  assert.equal(tenders[0].deadlineAt, "2027-01-15");
});

test("Country conversion, CPV prefix, and keyword filters work accurately", () => {
  assert.equal(iso2ToIso3("AT"), "AUT");
  assert.equal(iso3ToIso2("CHE"), "CH");
  assert.equal(normalizeDate("22.12.2026"), "2026-12-22");

  const sample = parseTedNotices([
    {
      "publication-number": "100-2026",
      "publication-date": "2026-12-20+01:00",
      "notice-title": { eng: "Austria – Software development – ERP Upgrade" },
      "buyer-country": ["AUT"],
      "classification-cpv": ["72212000"],
    },
  ])[0];

  assert.equal(matchesTenderFilters(sample, { cpvPrefixes: ["72"], keywords: ["erp"] }), true);
  assert.equal(matchesTenderFilters(sample, { cpvPrefixes: ["45"] }), false);
  assert.equal(matchesTenderFilters(sample, { sinceDate: "2026-12-21" }), false);
});

test("dataset_schema.json accepts live TenderRecord payloads with nullable optional fields", async () => {
  const { readFileSync } = await import("node:fs");
  const schemaUrl = new URL("../../.actor/dataset_schema.json", import.meta.url);
  const schema = JSON.parse(readFileSync(schemaUrl, "utf8")) as {
    fields: {
      required?: string[];
      properties: Record<string, { type: string | string[]; items?: { type: string } }>;
    };
  };

  const samples = [
    ...parseTedNotices([
      {
        "publication-number": "999999-2026",
        "publication-date": "2026-12-22+01:00",
        "notice-title": { eng: "Minimal TED notice with null optional fields" },
        "buyer-country": ["DEU"],
      },
    ]),
    ...parseBundHtml(`
      <div class="results-list__item">
        <h3 class="results-list__title"><a href="/detail?id=1">Minimal Bund notice</a></h3>
      </div>
    `),
  ];

  assert.equal(samples.length, 2);

  for (const record of samples) {
    const obj = record as unknown as Record<string, unknown>;
    for (const req of schema.fields.required ?? []) {
      assert.ok(req in obj && obj[req] !== undefined && obj[req] !== null, `Missing required field "${req}"`);
    }
    for (const [key, value] of Object.entries(obj)) {
      const prop = schema.fields.properties[key];
      assert.ok(prop, `Unexpected property "${key}" not defined in dataset_schema.json`);
      const allowed = Array.isArray(prop.type) ? prop.type : [prop.type];
      const actual = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
      assert.ok(
        allowed.includes(actual),
        `Field "${key}" has runtime type "${actual}", but dataset_schema.json only allows ${JSON.stringify(allowed)}`
      );
      if (actual === "array" && prop.items?.type) {
        for (const item of value as unknown[]) {
          assert.equal(typeof item, prop.items.type, `Array item in "${key}" must be ${prop.items.type}`);
        }
      }
    }
  }
});
