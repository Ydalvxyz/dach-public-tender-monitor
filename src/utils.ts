import { createHash } from "node:crypto";
import { Actor, log } from "apify";
import type { TenderRecord } from "./types.js";

export const DEFAULT_USER_AGENT =
  "OrbitGuardLabs-TenderMonitor/1.0 (+https://orbitguard-labs.example; Apify Actor)";

const ISO2_TO_ISO3: Record<string, string> = {
  DE: "DEU",
  AT: "AUT",
  CH: "CHE",
  FR: "FRA",
  NL: "NLD",
  BE: "BEL",
  LU: "LUX",
  IT: "ITA",
  ES: "ESP",
  PL: "POL",
  CZ: "CZE",
  DK: "DNK",
  SE: "SWE",
  NO: "NOR",
  FI: "FIN",
  IE: "IRL",
  PT: "PRT",
  HU: "HUN",
  RO: "ROU",
  BG: "BGR",
  SK: "SVK",
  SI: "SVN",
  HR: "HRV",
  GR: "GRC",
  EE: "EST",
  LV: "LVA",
  LT: "LTU",
  CY: "CYP",
  MT: "MLT",
};

const ISO3_TO_ISO2: Record<string, string> = Object.fromEntries(
  Object.entries(ISO2_TO_ISO3).map(([k, v]) => [v, k])
);

export function iso2ToIso3(code: string): string {
  const upper = code.trim().toUpperCase();
  if (upper.length === 3) return upper;
  return ISO2_TO_ISO3[upper] ?? upper;
}

export function iso3ToIso2(code: string): string {
  const upper = code.trim().toUpperCase();
  if (upper.length === 2) return upper;
  return ISO3_TO_ISO2[upper] ?? upper;
}

export function normalizeDate(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  if (!cleaned) return null;

  // DD.MM.YYYY (German date format used by Bund.de)
  const deMatch = cleaned.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (deMatch) {
    const [, dd, mm, yyyy] = deMatch;
    return `${yyyy}-${mm}-${dd}`;
  }

  // YYYY-MM-DD with optional timezone offset (used by TED API v3, e.g. 2026-12-22+01:00)
  const isoPrefix = cleaned.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoPrefix) {
    return isoPrefix[1];
  }

  const parsed = new Date(cleaned);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

export function computeTenderId(source: string, uniqueKey: string): string {
  const digest = createHash("sha256")
    .update(`${source}::${uniqueKey.trim().toLowerCase()}`)
    .digest("hex")
    .slice(0, 16);
  return `${source}-${digest}`;
}

export function computeTenderHash(parts: {
  source: string;
  externalRef: string | null;
  title: string;
  contractingAuthority: string | null;
  publishedAt: string | null;
  deadlineAt: string | null;
  url: string;
}): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export function matchesTenderFilters(
  tender: TenderRecord,
  options: { keywords?: string[]; cpvPrefixes?: string[]; sinceDate?: string }
): boolean {
  if (options.sinceDate && tender.publishedAt) {
    if (tender.publishedAt < options.sinceDate) {
      return false;
    }
  }

  const cpvPrefixes = (options.cpvPrefixes ?? [])
    .map((p) => p.replace(/[^\d]/g, ""))
    .filter(Boolean);

  if (cpvPrefixes.length > 0) {
    if (tender.cpvCodes.length === 0) return false;
    const matched = tender.cpvCodes.some((code) =>
      cpvPrefixes.some((prefix) => code.startsWith(prefix))
    );
    if (!matched) return false;
  }

  const keywords = (options.keywords ?? [])
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);

  if (keywords.length > 0) {
    const haystack = [
      tender.title,
      tender.contractingAuthority ?? "",
      tender.regionOrCity ?? "",
      tender.serviceCategory ?? "",
      tender.noticeType ?? "",
      ...tender.cpvCodes,
    ]
      .join(" ")
      .toLowerCase();

    if (!keywords.some((kw) => haystack.includes(kw))) {
      return false;
    }
  }

  return true;
}

export async function safeCharge(
  eventName: string,
  count = 1
): Promise<{ chargedCount: number; limitReached: boolean }> {
  if (count <= 0) return { chargedCount: 0, limitReached: false };
  try {
    const result = await Actor.charge({ eventName, count });
    return {
      chargedCount: result?.chargedCount ?? 0,
      limitReached: Boolean(result?.eventChargeLimitReached),
    };
  } catch (err) {
    log.debug(`PPE charge skipped locally for event "${eventName}": ${(err as Error).message}`);
    return { chargedCount: 0, limitReached: false };
  }
}
