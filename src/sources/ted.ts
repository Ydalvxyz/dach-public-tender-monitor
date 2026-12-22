import type { TenderRecord } from "../types.js";
import {
  computeTenderHash,
  computeTenderId,
  DEFAULT_USER_AGENT,
  iso2ToIso3,
  iso3ToIso2,
  normalizeDate,
} from "../utils.js";

export const TED_SEARCH_URL = "https://api.ted.europa.eu/v3/notices/search";

interface TedNoticeRaw {
  "publication-number"?: string;
  "publication-date"?: string;
  "notice-type"?: string;
  "notice-title"?: Record<string, string>;
  "title-proc"?: Record<string, string>;
  "buyer-name"?: Record<string, string[]>;
  "buyer-country"?: string[];
  "buyer-city"?: Record<string, string[]>;
  "classification-cpv"?: string[];
  "deadline-receipt-tender-date-lot"?: string[];
  "estimated-value-glo"?: number | string;
  "estimated-value-cur-glo"?: string;
}

function pickLocalizedString(map?: Record<string, string>): string | null {
  if (!map || typeof map !== "object") return null;
  for (const key of ["eng", "deu", "fra", "mul"]) {
    if (typeof map[key] === "string" && map[key].trim()) {
      return map[key].trim();
    }
  }
  const first = Object.values(map).find((v) => typeof v === "string" && v.trim());
  return first ? first.trim() : null;
}

function pickLocalizedListFirst(map?: Record<string, string[]>): string | null {
  if (!map || typeof map !== "object") return null;
  for (const key of ["deu", "eng", "mul", "fra"]) {
    const arr = map[key];
    if (Array.isArray(arr) && arr.length > 0 && arr[0]?.trim()) {
      return arr[0].trim();
    }
  }
  for (const arr of Object.values(map)) {
    if (Array.isArray(arr) && arr.length > 0 && arr[0]?.trim()) {
      return arr[0].trim();
    }
  }
  return null;
}

export function buildTedQuery(options: {
  countries: string[];
  onlyOpenTenders: boolean;
  sinceDate?: string;
  cpvPrefixes?: string[];
}): string {
  const clauses: string[] = [];

  const iso3Countries = options.countries.map(iso2ToIso3).filter(Boolean);
  if (iso3Countries.length > 0) {
    clauses.push(`buyer-country IN (${iso3Countries.join(" ")})`);
  }

  if (options.onlyOpenTenders) {
    clauses.push("notice-type IN (cn-standard cn-social cn-desg)");
  }

  const sinceRaw = options.sinceDate
    ? options.sinceDate.replace(/-/g, "")
    : (() => {
        const d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        return d.toISOString().slice(0, 10).replace(/-/g, "");
      })();
  clauses.push(`publication-date >= ${sinceRaw}`);

  return `${clauses.join(" AND ")} SORT BY publication-date DESC`;
}

export function parseTedNotices(
  notices: TedNoticeRaw[],
  scrapedAt = new Date().toISOString()
): TenderRecord[] {
  const records: TenderRecord[] = [];

  for (const n of notices) {
    const pubNumber = n["publication-number"]?.trim();
    if (!pubNumber) continue;

    const title =
      pickLocalizedString(n["notice-title"]) ||
      pickLocalizedString(n["title-proc"]) ||
      `TED Notice ${pubNumber}`;

    const contractingAuthority = pickLocalizedListFirst(n["buyer-name"]);
    const rawCountry = n["buyer-country"]?.[0] ?? "EU";
    const country = iso3ToIso2(rawCountry);
    const regionOrCity = pickLocalizedListFirst(n["buyer-city"]);
    const cpvCodes = [...new Set((n["classification-cpv"] ?? []).map((c) => c.trim()).filter(Boolean))];
    const publishedAt = normalizeDate(n["publication-date"]);
    const deadlineAt = normalizeDate(n["deadline-receipt-tender-date-lot"]?.[0]);

    const rawVal = n["estimated-value-glo"];
    const parsedVal =
      typeof rawVal === "number"
        ? rawVal
        : typeof rawVal === "string" && rawVal.trim() !== "" && !Number.isNaN(Number(rawVal))
        ? Number(rawVal)
        : null;

    const currency = parsedVal !== null ? (n["estimated-value-cur-glo"]?.trim() || "EUR") : null;
    const url = `https://ted.europa.eu/en/notice/-/detail/${encodeURIComponent(pubNumber)}`;

    const tenderId = computeTenderId("ted-eu", pubNumber);
    const contentHash = computeTenderHash({
      source: "ted-eu",
      externalRef: pubNumber,
      title,
      contractingAuthority,
      publishedAt,
      deadlineAt,
      url,
    });

    records.push({
      tenderId,
      contentHash,
      source: "ted-eu",
      externalRef: pubNumber,
      title,
      contractingAuthority,
      country,
      regionOrCity,
      cpvCodes,
      noticeType: n["notice-type"]?.trim() || null,
      serviceCategory: null,
      publishedAt,
      deadlineAt,
      estimatedValue: parsedVal,
      currency,
      url,
      scrapedAt,
    });
  }

  return records;
}

export async function fetchTedTenders(options: {
  countries: string[];
  onlyOpenTenders: boolean;
  sinceDate?: string;
  cpvPrefixes?: string[];
  limit: number;
  scrapedAt?: string;
}): Promise<TenderRecord[]> {
  const query = buildTedQuery(options);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  try {
    const res = await fetch(TED_SEARCH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": DEFAULT_USER_AGENT,
      },
      body: JSON.stringify({
        query,
        fields: [
          "publication-number",
          "publication-date",
          "notice-title",
          "title-proc",
          "buyer-name",
          "buyer-country",
          "buyer-city",
          "classification-cpv",
          "deadline-receipt-tender-date-lot",
          "estimated-value-glo",
          "estimated-value-cur-glo",
          "notice-type",
        ],
        limit: Math.max(1, Math.min(100, options.limit)),
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const body = (await res.text()).slice(0, 300);
      throw new Error(`TED API HTTP ${res.status}: ${body}`);
    }

    const data = (await res.json()) as { notices?: TedNoticeRaw[] };
    return parseTedNotices(data.notices ?? [], options.scrapedAt);
  } finally {
    clearTimeout(timer);
  }
}
