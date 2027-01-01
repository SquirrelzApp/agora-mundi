import "./_load-env";
import { prisma } from "../src/lib/prisma";
import { seedBotPersonas } from "../src/lib/bot/seeder";

async function main() {
  const t0 = Date.now();
  console.log("[bot-seed] Syncing internal global persona pool...");
  const summary = await seedBotPersonas();
  console.log(
    `[bot-seed] Done in ${((Date.now() - t0) / 1000).toFixed(2)}s — created: ${summary.created}, updated: ${summary.updated}, skippedHumanCollision: ${summary.skippedHumanCollision}, totalConfigured: ${summary.totalConfigured}.`
  );
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error("[bot-seed] Error:", err);
  await prisma.$disconnect();
  process.exit(1);
});
