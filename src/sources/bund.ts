import * as cheerio from "cheerio";
import type { TenderRecord } from "../types.js";
import {
  computeTenderHash,
  computeTenderId,
  DEFAULT_USER_AGENT,
  normalizeDate,
} from "../utils.js";

export const BUND_BASE_URL = "https://service.bund.de";

export function parseBundHtml(
  html: string,
  scrapedAt = new Date().toISOString()
): TenderRecord[] {
  const $ = cheerio.load(html);
  const records: TenderRecord[] = [];

  $(".results-list__item").each((_, el) => {
    const item = $(el);
    const linkEl = item.find("h3.results-list__title a").first();
    const title = linkEl.text().replace(/\s+/g, " ").trim();
    const href = linkEl.attr("href")?.trim();
    if (!title || !href) return;

    const url = href.startsWith("http") ? href : `${BUND_BASE_URL}${href}`;
    const uidMatch = url.match(/tenderUid(?:%5D|\])=(\d+)/i);
    const externalRef = uidMatch ? `bund-${uidMatch[1]}` : null;

    const contractingAuthority =
      item.find(".results-list__meta--provider").first().text().replace(/\s+/g, " ").trim() || null;

    let serviceCategory: string | null = null;
    let noticeType: string | null = null;
    let regionOrCity: string | null = null;

    item.find(".results-list__meta-list li.results-list__meta").each((__, li) => {
      const label = $(li).find(".results-list__meta-label").text().trim().toLowerCase();
      const fullText = $(li).text().replace(/\s+/g, " ").trim();
      const value = fullText.replace(/^[^:]+:\s*/, "").trim();
      if (!value) return;
      if (label.includes("leistung")) serviceCategory = value;
      else if (label.includes("vergabeart")) noticeType = value;
      else if (label.includes("ort")) regionOrCity = value;
    });

    const rawDeadline = item
      .find(".results-list__deadline")
      .first()
      .text()
      .replace(/\s+/g, " ")
      .replace(/^[^:]+:\s*/, "")
      .trim();

    const rawPubDate = item
      .find(".results-list__publication-date")
      .first()
      .text()
      .replace(/\s+/g, " ")
      .replace(/^[^:]+:\s*/, "")
      .trim();

    const deadlineAt = normalizeDate(rawDeadline);
    const publishedAt = normalizeDate(rawPubDate);

    const tenderId = computeTenderId("bund-de", externalRef || url);
    const contentHash = computeTenderHash({
      source: "bund-de",
      externalRef,
      title,
      contractingAuthority,
      publishedAt,
      deadlineAt,
      url,
    });

    records.push({
      tenderId,
      contentHash,
      source: "bund-de",
      externalRef,
      title,
      contractingAuthority,
      country: "DE",
      regionOrCity,
      cpvCodes: [],
      noticeType,
      serviceCategory,
      publishedAt,
      deadlineAt,
      estimatedValue: null,
      currency: null,
      url,
      scrapedAt,
    });
  });

  return records;
}

export async function fetchBundTenders(options: {
  onlyOpenTenders: boolean;
  keywords?: string[];
  limit: number;
  scrapedAt?: string;
}): Promise<TenderRecord[]> {
  const allRecords: TenderRecord[] = [];
  const maxPages = Math.max(1, Math.min(5, Math.ceil(options.limit / 10) + 1));
  const queryText = options.keywords?.length === 1 ? options.keywords[0] : "";

  for (let page = 1; page <= maxPages; page++) {
    if (allRecords.length >= options.limit) break;

    const params = new URLSearchParams();
    params.set("tx_solr[tenderType]", options.onlyOpenTenders ? "open" : "all");
    params.set("tx_solr[sort]", "created desc");
    if (queryText) params.set("tx_solr[q]", queryText);
    if (page > 1) params.set("tx_solr[page]", String(page));

    const url = `${BUND_BASE_URL}/ausschreibungen?${params.toString()}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);

    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": DEFAULT_USER_AGENT,
          Accept: "text/html,application/xhtml+xml,*/*",
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Bund.de HTTP ${res.status} for ${url}`);
      }
      const html = await res.text();
      const pageRecords = parseBundHtml(html, options.scrapedAt);
      if (pageRecords.length === 0) break;
      allRecords.push(...pageRecords);
    } finally {
      clearTimeout(timer);
    }
  }

  return allRecords;
}
