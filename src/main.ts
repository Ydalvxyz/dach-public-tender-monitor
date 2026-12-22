import { Actor, log } from "apify";
import { fetchBundTenders } from "./sources/bund.js";
import { fetchTedTenders } from "./sources/ted.js";
import {
  ALL_TENDER_SOURCES,
  type TenderActorInput,
  type TenderRecord,
  type TenderSourceId,
} from "./types.js";
import { matchesTenderFilters, safeCharge } from "./utils.js";

const PUSH_BATCH_SIZE = 25;

await Actor.init();

try {
  const input = (await Actor.getInput<TenderActorInput>()) ?? {};
  const requestedSources: TenderSourceId[] =
    Array.isArray(input.sources) && input.sources.length > 0
      ? input.sources.filter((s): s is TenderSourceId => ALL_TENDER_SOURCES.includes(s))
      : ALL_TENDER_SOURCES;

  const countries =
    Array.isArray(input.countries) && input.countries.length > 0
      ? input.countries.map((c) => c.trim().toUpperCase()).filter(Boolean)
      : ["DE", "AT", "CH"];

  const keywords = input.keywords ?? [];
  const cpvPrefixes = input.cpvPrefixes ?? [];
  const onlyOpenTenders = input.onlyOpenTenders ?? true;
  const sinceDate = input.sinceDate?.trim() || undefined;
  const maxItems = Math.max(1, Math.min(1000, input.maxItems ?? 50));
  const maxItemsPerSource = Math.max(1, Math.min(500, input.maxItemsPerSource ?? 25));
  const scrapedAt = new Date().toISOString();

  log.info("Starting DACH & EU Public Tender Monitor", {
    sources: requestedSources,
    countries,
    onlyOpenTenders,
    keywords,
    cpvPrefixes,
    sinceDate: sinceDate ?? null,
    maxItems,
    maxItemsPerSource,
  });

  await safeCharge("run-start", 1);

  const seenIds = new Set<string>();
  const collected: TenderRecord[] = [];
  const sourceStats: Record<string, { fetched: number; emitted: number; error?: string }> = {};

  for (const source of requestedSources) {
    if (collected.length >= maxItems) break;

    try {
      const fetchLimit = Math.min(100, Math.max(maxItemsPerSource * 2, 30));
      const rawRecords =
        source === "ted-eu"
          ? await fetchTedTenders({
              countries,
              onlyOpenTenders,
              sinceDate,
              cpvPrefixes,
              limit: fetchLimit,
              scrapedAt,
            })
          : await fetchBundTenders({
              onlyOpenTenders,
              keywords,
              limit: fetchLimit,
              scrapedAt,
            });

      let emittedForSource = 0;
      for (const rec of rawRecords) {
        if (collected.length >= maxItems || emittedForSource >= maxItemsPerSource) break;
        if (seenIds.has(rec.tenderId)) continue;
        if (!matchesTenderFilters(rec, { keywords, cpvPrefixes, sinceDate })) continue;

        seenIds.add(rec.tenderId);
        collected.push(rec);
        emittedForSource++;
      }

      sourceStats[source] = { fetched: rawRecords.length, emitted: emittedForSource };
      log.info(`Source "${source}" completed`, sourceStats[source]);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      sourceStats[source] = { fetched: 0, emitted: 0, error: message };
      log.error(`Source "${source}" failed: ${message}`);
    }
  }

  collected.sort((a, b) =>
    String(b.publishedAt ?? "").localeCompare(String(a.publishedAt ?? ""))
  );

  if (collected.length > 0) {
    for (let i = 0; i < collected.length; i += PUSH_BATCH_SIZE) {
      const batch = collected.slice(i, i + PUSH_BATCH_SIZE);
      await Actor.pushData(batch);
    }
    const charge = await safeCharge("tender-extracted", collected.length);
    log.info("Pushed tender records to dataset", {
      totalEmitted: collected.length,
      batches: Math.ceil(collected.length / PUSH_BATCH_SIZE),
      ppeCharged: charge.chargedCount,
      limitReached: charge.limitReached,
    });
  } else {
    log.warning("No public tenders matched the provided filters.");
  }

  await Actor.setValue("RUN_SUMMARY", {
    brand: "OrbitGuard Labs",
    actor: "dach-public-tender-monitor",
    scrapedAt,
    totalEmitted: collected.length,
    sourceStats,
  });

  await Actor.exit();
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  const stack = err instanceof Error ? err.stack : undefined;
  log.error("Actor run failed with unhandled error", { message, stack });
  await Actor.fail(message);
}
