# DACH & EU Public Tender Monitor (TED API v3 + Bund.de)

Built by **OrbitGuard Labs** (`orbitguard-labs`).

A fast, zero-browser Apify Pay-Per-Event (PPE) Actor that monitors official German, Austrian, Swiss (DACH), and European Union public procurement notices from **TED (Tenders Electronic Daily API v3)** and **Bund.de (`service.bund.de`)**, returning normalized B2B tender records with CPV codes, deadlines, buyer details, estimated contract values, and deterministic SHA-256 diff hashes.

## Live Official Sources Included

| Source ID | Portal | Coverage | Integration |
| :--- | :--- | :--- | :--- |
| `ted-eu` | TED — Official Journal of the EU | DACH (`DE`, `AT`, `CH`) & all EU states | Official TED Search API v3 (`POST https://api.ted.europa.eu/v3/notices/search`) |
| `bund-de` | Bund.de (`service.bund.de`) | Germany (Federal, State & Municipal) | Direct server-rendered HTML extraction of open tenders (`Ausschreibungen`) |

## Use Cases (B2B & AI Agents / MCP)

- **B2B Sales & Bid Teams (IT, Construction, Engineering, Consulting):** Receive daily filtered alerts on open public tenders matching target CPV prefixes (e.g. `72` for IT services, `45` for construction, `79` for business services) and keywords.
- **CRM / Lead-Gen Automation:** Pipe structured tender records directly into HubSpot, Salesforce, Notion, or Slack webhooks using deterministic `tenderId` and `contentHash` deduplication.
- **MCP / AI Agent Workflows:** Expose as an Apify MCP tool so procurement and sales copilots can search live DACH public RFPs on demand.

## Pay-Per-Event (PPE) Pricing Configuration

This Actor emits two PPE events via `Actor.charge()`:
- **`run-start`** — suggested price: **$0.01** per Actor run
- **`tender-extracted`** — suggested price: **$0.005** per emitted tender record

Local runs without PPE pricing configured degrade gracefully and execute with zero errors.

## Input Example

```json
{
  "sources": ["ted-eu", "bund-de"],
  "countries": ["DE", "AT", "CH"],
  "keywords": [],
  "cpvPrefixes": [],
  "onlyOpenTenders": true,
  "maxItems": 50,
  "maxItemsPerSource": 25
}
```

## Output Record Schema

```json
{
  "tenderId": "ted-eu-a1b2c3d4e5f67890",
  "contentHash": "e3b0c44298fc1c149afbf4c8996fb924...",
  "source": "ted-eu",
  "externalRef": "890361-2026",
  "title": "Germany – IT consulting – Cloud Platform Modernization",
  "contractingAuthority": "Berliner Verkehrsbetriebe",
  "country": "DE",
  "regionOrCity": "Berlin",
  "cpvCodes": ["72200000", "72260000"],
  "noticeType": "cn-standard",
  "serviceCategory": null,
  "publishedAt": "2026-12-22",
  "deadlineAt": "2027-01-20",
  "estimatedValue": 450000,
  "currency": "EUR",
  "url": "https://ted.europa.eu/en/notice/-/detail/890361-2026",
  "scrapedAt": "2026-12-22T18:50:00.000Z"
}
```

## Local Development & Verification

```bash
npm install
npm test
npm start
```
