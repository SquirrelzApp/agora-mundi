import "./_load-env";
import { prisma } from "../src/lib/prisma";
import { getBotConfig } from "../src/lib/bot/config";
import { getBotStatusReport } from "../src/lib/bot/quota";
import { runBotCommunityTick } from "../src/lib/bot/engine";

function parseArgs(argv: string[]) {
  const flags = {
    dryRun: argv.includes("--dry-run"),
    force: argv.includes("--force"),
    statusOnly: argv.includes("--status"),
    skipMicro: argv.includes("--no-micro"),
    maxComments: undefined as number | undefined,
  };

  for (const arg of argv) {
    if (arg.startsWith("--comments=")) {
      const n = Number.parseInt(arg.slice("--comments=".length), 10);
      if (Number.isFinite(n) && n >= 1 && n <= 4) {
        flags.maxComments = n;
      }
    }
  }
  return flags;
}

async function waitForDatabase(maxAttempts = 3): Promise<void> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return;
    } catch (err) {
      console.warn(
        `[bot-tick] DB connectivity check failed (attempt ${attempt}/${maxAttempts}):`,
        err instanceof Error ? err.message : err
      );
      if (attempt === maxAttempts) throw err;
      await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));
  await waitForDatabase(3);

  if (flags.statusOnly) {
    const report = await getBotStatusReport(getBotConfig());
    console.log(JSON.stringify(report, null, 2));
    await prisma.$disconnect();
    return;
  }

  const t0 = Date.now();
  console.log(
    `[bot-tick] Starting cycle (dryRun=${flags.dryRun}, force=${flags.force})...`
  );

  const summary = await runBotCommunityTick({
    dryRun: flags.dryRun,
    force: flags.force,
    maxComments: flags.maxComments,
    skipMicroInteractions: flags.skipMicro,
  });

  console.log(
    `[bot-tick] Done in ${((Date.now() - t0) / 1000).toFixed(2)}s — ` +
      `model=${summary.model}, geminiCalled=${summary.geminiCalled}, ` +
      `comments=${summary.commentsCreated}, replies=${summary.repliesCreated}, ` +
      `reactions=${summary.reactionsCreated}, votes=${summary.votesCreated}, follows=${summary.followsCreated}, ` +
      `tokens=${summary.inputTokens}+${summary.outputTokens}, remainingRpd=${summary.remainingRpd}` +
      (summary.llmSkippedReason ? `, skipped=${summary.llmSkippedReason}` : "") +
      (summary.rateLimited ? `, rateLimited=true cooldownUntil=${summary.cooldownUntil}` : "")
  );

  if (summary.rejectedDrafts.length > 0) {
    console.log("[bot-tick] Rejected drafts:", JSON.stringify(summary.rejectedDrafts));
  }

  if (summary.createdPreviews.length > 0) {
    for (const p of summary.createdPreviews) {
      console.log(
        `  [${p.mode}] @${p.username} (${p.countryCode}/${p.language}, ${p.stance}): "${p.content}"`
      );
    }
  }

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("[bot-tick] Fatal error:", err);
  await prisma.$disconnect();
  process.exit(1);
});
