import path from "node:path";

export const SITE_URL = "https://globetake.com";
export const REPO_ROOT = path.resolve(process.cwd());
export const PIPELINE_DIR = path.join(REPO_ROOT, ".social-pipeline");
export const STATE_FILE = path.join(PIPELINE_DIR, "state.json");
export const OUT_DIR = path.join(PIPELINE_DIR, "out");
export const ASSETS_DIR = path.join(REPO_ROOT, "scripts", "social-pipeline", "assets");
export const DEFAULT_AUDIO_PATH = path.join(ASSETS_DIR, "v10.wav");

export const PLATFORMS = ["youtube", "tiktok", "x", "instagram", "facebook"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const MOTION_PRESETS = ["zoom-in-slow", "pan-right", "pan-left", "zoom-out"] as const;
export type MotionPreset = (typeof MOTION_PRESETS)[number];

export interface TargetAccount {
  platform: Platform;
  handle: string;
  displayName: string;
  url: string;
  uploadUrl: string;
  channelId?: string;
  pageId?: string;
  notes?: string;
}

export const TARGET_ACCOUNTS: Record<Platform, TargetAccount> = {
  youtube: {
    platform: "youtube",
    handle: "@globetakecom",
    displayName: "globeTake",
    url: "https://www.youtube.com/@globetakecom",
    uploadUrl: "https://studio.youtube.com/channel/UCTm79pKoiibMkWjPnqc_lBw",
    channelId: "UCTm79pKoiibMkWjPnqc_lBw",
    notes: "Verify Studio URL contains UCTm79pKoiibMkWjPnqc_lBw before uploading.",
  },
  tiktok: {
    platform: "tiktok",
    handle: "@globetake",
    displayName: "globeTake",
    url: "https://www.tiktok.com/@globetake",
    uploadUrl: "https://www.tiktok.com/tiktokstudio/upload",
    notes: "Verify active profile is @globetake (NOT @khan.ingilizce).",
  },
  x: {
    platform: "x",
    handle: "@globetakecom",
    displayName: "globeTake",
    url: "https://x.com/globetakecom",
    uploadUrl: "https://x.com/compose/post",
    notes: "Verify active account is @globetakecom (NOT @MakaleVadisi).",
  },
  instagram: {
    platform: "instagram",
    handle: "@globetakenews",
    displayName: "globeTake",
    url: "https://www.instagram.com/globetakenews/",
    uploadUrl: "https://www.instagram.com/globetakenews/",
    notes: "Verify active account is @globetakenews (NOT @khaningilizce or @anilcetn).",
  },
  facebook: {
    platform: "facebook",
    handle: "GlobeTake",
    displayName: "GlobeTake",
    url: "https://www.facebook.com/profile.php?id=61597706533908",
    uploadUrl: "https://www.facebook.com/reels/create",
    pageId: "61597706533908",
    notes: "Verify acting as Page GlobeTake (61597706533908), not personal profile.",
  },
};

/**
 * HARD GUARDRAIL: Never interact with, post to, or modify these accounts.
 */
export const PROTECTED_ACCOUNTS: Record<Platform, string[]> = {
  youtube: ["Anıl Çetin", "KHAN İngilizce", "ASMRShow", "Kaan’ın Masalları", "Makale Vadisi"],
  tiktok: ["@khan.ingilizce", "khan.ingilizce"],
  x: ["@MakaleVadisi", "MakaleVadisi"],
  instagram: ["@khaningilizce", "khaningilizce", "@anilcetn", "anilcetn"],
  facebook: ["Anıl Çetin"],
};

export const SCORING_CONFIG = {
  countryCooldownHours: 18,
  countrySoftCooldownHours: 36,
  breakingScoreThreshold: 76,
  breakingMaxAgeHours: 4,
  breakingCooldownMinutes: 90,
  headlineDuplicateThreshold: 0.72,
  retentionDays: 7,
};

export const BREAKING_KEYWORDS = [
  "war",
  "ceasefire",
  "invasion",
  "strike",
  "attack",
  "missile",
  "nuclear",
  "coup",
  "emergency",
  "earthquake",
  "tsunami",
  "hurricane",
  "sanctions",
  "tariff",
  "tariffs",
  "central bank",
  "interest rate",
  "rate cut",
  "rate hike",
  "recession",
  "inflation",
  "default",
  "election",
  "resigns",
  "impeach",
  "parliament",
  "supreme court",
  "treaty",
  "summit",
  "budget",
  "crisis",
  "protest",
  "protests",
  "shutdown",
  "collapse",
  "assassination",
  "cyberattack",
  "blackout",
];
