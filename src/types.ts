export type TenderSourceId = "ted-eu" | "bund-de";

export interface TenderActorInput {
  sources?: TenderSourceId[];
  countries?: string[];
  keywords?: string[];
  cpvPrefixes?: string[];
  onlyOpenTenders?: boolean;
  sinceDate?: string;
  maxItems?: number;
  maxItemsPerSource?: number;
}

export interface TenderRecord {
  tenderId: string;
  contentHash: string;
  source: TenderSourceId;
  externalRef: string | null;
  title: string;
  contractingAuthority: string | null;
  country: string;
  regionOrCity: string | null;
  cpvCodes: string[];
  noticeType: string | null;
  serviceCategory: string | null;
  publishedAt: string | null;
  deadlineAt: string | null;
  estimatedValue: number | null;
  currency: string | null;
  url: string;
  scrapedAt: string;
}

export const ALL_TENDER_SOURCES: TenderSourceId[] = ["ted-eu", "bund-de"];
