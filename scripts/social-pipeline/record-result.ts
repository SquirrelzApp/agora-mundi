import fs from "node:fs";
import path from "node:path";
import { Platform, PLATFORMS, SCORING_CONFIG } from "./config";
import {
  cleanupOldMedia,
  loadState,
  normalizeHeadline,
  PlatformPublishStatus,
  PlatformResult,
  saveState,
} from "./state";
import type { PipelineJob } from "./select-news";

function parseArgs(argv: string[]) {
  const args = {
    jobPath: "",
    resultsJson: "{}",
    dryRun: false,
    noCleanup: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--job" && argv[i + 1]) args.jobPath = argv[++i];
    else if (a === "--results" && argv[i + 1]) args.resultsJson = argv[++i];
    else if (a === "--dry-run") args.dryRun = true;
    else if (a === "--no-cleanup") args.noCleanup = true;
  }
  return args;
}

type InputResults = Partial<
  Record<
    Platform,
    {
      status: PlatformPublishStatus;
      url?: string;
      reason?: string;
    }
  >
>;

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.jobPath) {
    console.error(
      "Usage: node --env-file=.env --import tsx scripts/social-pipeline/record-result.ts --job <job.json> --results '<json>' [--dry-run]"
    );
    process.exit(1);
  }

  const jobFile = path.resolve(args.jobPath);
  const job = JSON.parse(fs.readFileSync(jobFile, "utf8")) as PipelineJob;
  const inputResults = JSON.parse(args.resultsJson) as InputResults;
  const nowIso = new Date().toISOString();

  const normalizedPlatforms: Partial<Record<Platform, PlatformResult>> = {};
  for (const p of PLATFORMS) {
    const entry = inputResults[p];
    if (entry) {
      normalizedPlatforms[p] = {
        status: args.dryRun ? "dry_run" : entry.status,
        url: entry.url,
        reason: entry.reason,
        updatedAt: nowIso,
      };
    } else if (args.dryRun) {
      normalizedPlatforms[p] = {
        status: "dry_run",
        reason: "Dry-run mode — browser upload skipped",
        updatedAt: nowIso,
      };
    }
  }

  const state = loadState();
  const existing = state.posts[job.agendaId];

  const anyPublished = Object.values(normalizedPlatforms).some(
    (r) => r?.status === "published"
  );

  if (!args.dryRun) {
    state.posts[job.agendaId] = {
      agendaId: job.agendaId,
      countryCode: job.country.code,
      countryName: job.country.name,
      category: job.story.category,
      headline: job.story.headline,
      normalizedHeadline: normalizeHeadline(job.story.headline),
      score: job.score,
      isBreaking: job.isBreaking,
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
      videoPath: job.render.videoPath,
      platforms: {
        ...(existing?.platforms ?? {}),
        ...normalizedPlatforms,
      },
    };

    if (anyPublished) {
      state.totalPublishedRuns += 1;
      state.lastPublishedAt = nowIso;
      if (job.isBreaking) {
        state.lastBreakingPublishedAt = nowIso;
      }
      state.recentCountries = [
        { countryCode: job.country.code, publishedAt: nowIso, agendaId: job.agendaId },
        ...state.recentCountries.filter((r) => r.agendaId !== job.agendaId),
      ].slice(0, 30);

      state.recentCategories = [
        { category: job.story.category, publishedAt: nowIso, agendaId: job.agendaId },
        ...state.recentCategories.filter((r) => r.agendaId !== job.agendaId),
      ].slice(0, 30);
    }

    saveState(state);
  }

  const removedDirs = args.noCleanup ? [] : cleanupOldMedia(SCORING_CONFIG.retentionDays);

  console.log(
    JSON.stringify(
      {
        recorded: !args.dryRun,
        dryRun: args.dryRun,
        agendaId: job.agendaId,
        anyPublished,
        platforms: normalizedPlatforms,
        cleanedUpMediaDirs: removedDirs,
      },
      null,
      2
    )
  );
}

main();
