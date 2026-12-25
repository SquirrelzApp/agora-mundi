import fs from "node:fs";
import path from "node:path";
import { OUT_DIR, PIPELINE_DIR, Platform, SCORING_CONFIG, STATE_FILE } from "./config";

export type PlatformPublishStatus =
  | "published"
  | "needs_manual_action"
  | "failed"
  | "skipped"
  | "dry_run";

export interface PlatformResult {
  status: PlatformPublishStatus;
  url?: string;
  reason?: string;
  updatedAt: string;
}

export interface PostRecord {
  agendaId: string;
  countryCode: string;
  countryName: string;
  category: string;
  headline: string;
  normalizedHeadline: string;
  score: number;
  isBreaking: boolean;
  createdAt: string;
  updatedAt: string;
  videoPath?: string;
  platforms: Partial<Record<Platform, PlatformResult>>;
}

export interface PipelineState {
  version: 1;
  updatedAt: string;
  totalPublishedRuns: number;
  lastPublishedAt?: string;
  lastBreakingPublishedAt?: string;
  posts: Record<string, PostRecord>;
  recentCountries: Array<{ countryCode: string; publishedAt: string; agendaId: string }>;
  recentCategories: Array<{ category: string; publishedAt: string; agendaId: string }>;
}

const STOPWORDS = new Set([
  "the", "a", "an", "in", "on", "at", "to", "for", "of", "and", "or", "as",
  "by", "with", "from", "into", "over", "after", "amid", "says", "say", "is",
  "are", "was", "were", "be", "has", "have", "had", "will", "its", "their",
  "new", "us", "uk", "un", "eu",
]);

export function normalizeHeadline(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function headlineTokens(text: string): Set<string> {
  const words = normalizeHeadline(text)
    .split(" ")
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
  return new Set(words);
}

export function headlineSimilarity(a: string, b: string): number {
  const setA = headlineTokens(a);
  const setB = headlineTokens(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function createEmptyState(): PipelineState {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    totalPublishedRuns: 0,
    posts: {},
    recentCountries: [],
    recentCategories: [],
  };
}

export function loadState(): PipelineState {
  if (!fs.existsSync(STATE_FILE)) {
    return createEmptyState();
  }
  try {
    const raw = fs.readFileSync(STATE_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<PipelineState>;
    return {
      version: 1,
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
      totalPublishedRuns: parsed.totalPublishedRuns ?? 0,
      lastPublishedAt: parsed.lastPublishedAt,
      lastBreakingPublishedAt: parsed.lastBreakingPublishedAt,
      posts: parsed.posts ?? {},
      recentCountries: parsed.recentCountries ?? [],
      recentCategories: parsed.recentCategories ?? [],
    };
  } catch (err) {
    throw new Error(`Failed to parse ${STATE_FILE}: ${(err as Error).message}`);
  }
}

export function saveState(state: PipelineState): void {
  fs.mkdirSync(PIPELINE_DIR, { recursive: true });
  state.updatedAt = new Date().toISOString();
  const tmpFile = `${STATE_FILE}.tmp.${process.pid}`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), "utf8");
  fs.renameSync(tmpFile, STATE_FILE);
}

export function isAlreadyProcessed(state: PipelineState, agendaId: string): boolean {
  const rec = state.posts[agendaId];
  if (!rec) return false;
  const statuses = Object.values(rec.platforms).map((p) => p?.status);
  // Treat as already processed if at least one platform was published or attempted live
  return statuses.some((s) => s === "published" || s === "needs_manual_action");
}

export function isNearDuplicateHeadline(state: PipelineState, headline: string): PostRecord | null {
  for (const rec of Object.values(state.posts)) {
    const statuses = Object.values(rec.platforms).map((p) => p?.status);
    if (!statuses.some((s) => s === "published")) continue;
    if (headlineSimilarity(rec.headline, headline) >= SCORING_CONFIG.headlineDuplicateThreshold) {
      return rec;
    }
  }
  return null;
}

export function cleanupOldMedia(retentionDays = SCORING_CONFIG.retentionDays): string[] {
  if (!fs.existsSync(OUT_DIR)) return [];
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const removed: string[] = [];

  for (const entry of fs.readdirSync(OUT_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const fullPath = path.join(OUT_DIR, entry.name);
    const stat = fs.statSync(fullPath);
    if (stat.mtimeMs < cutoffMs) {
      fs.rmSync(fullPath, { recursive: true, force: true });
      removed.push(entry.name);
    }
  }
  return removed;
}
