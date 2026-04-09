import { createHash, randomUUID } from "node:crypto";

import type { AssistantSettings, FocusedRegionType } from "@screen-buddy/shared";

const MOVIE_APPS = [
  "iina",
  "quicktime",
  "vlc",
  "infuse",
  "netflix",
  "youtube",
  "bilibili",
  "plex",
  "mpv",
];

const CHAT_APPS = [
  "wechat",
  "telegram",
  "discord",
  "messages",
  "slack",
  "whatsapp",
  "feishu",
  "qq",
  "xiaohongshu",
];

export function normalizeAppName(appName: string): string {
  return appName.trim().toLowerCase();
}

export function isMovieApp(appName: string): boolean {
  const normalized = normalizeAppName(appName);
  return MOVIE_APPS.some((item) => normalized.includes(item));
}

export function isChatApp(appName: string): boolean {
  const normalized = normalizeAppName(appName);
  return CHAT_APPS.some((item) => normalized.includes(item));
}

export function shouldExcludeApp(
  appName: string,
  settings: AssistantSettings,
): boolean {
  const normalized = normalizeAppName(appName);
  return settings.excludedApps.some((item) =>
    normalized.includes(item.trim().toLowerCase()),
  );
}

export function inferFocusedRegionType(
  appName: string,
  ocrText: string,
): FocusedRegionType {
  if (isMovieApp(appName)) {
    return "movie_subtitle";
  }

  if (isChatApp(appName)) {
    return "chat_input";
  }

  const lines = ocrText
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (
    lines.length > 0 &&
    lines[lines.length - 1] &&
    /[。！？.!?]$/.test(lines[lines.length - 1]) === false
  ) {
    return "chat_input";
  }

  return "general";
}

export function createFrameHash(pngBuffer: Buffer): string {
  return createHash("sha1").update(pngBuffer).digest("hex");
}

export function createObservationId(): string {
  return randomUUID();
}

export function sampleBitmapDifference(
  previousBitmap: Buffer | null,
  nextBitmap: Buffer,
): number {
  if (!previousBitmap || previousBitmap.length !== nextBitmap.length) {
    return 1;
  }

  const stride = 128;
  let total = 0;
  let compared = 0;

  for (let index = 0; index < nextBitmap.length; index += stride) {
    total += Math.abs(nextBitmap[index] - previousBitmap[index]) / 255;
    compared += 1;
  }

  return compared === 0 ? 0 : total / compared;
}

export function hasMeaningfulTextChange(
  previousText: string,
  nextText: string,
): boolean {
  const previous = previousText.trim();
  const next = nextText.trim();

  if (!previous && !next) {
    return false;
  }

  if (!previous || !next) {
    return true;
  }

  if (previous === next) {
    return false;
  }

  return Math.abs(previous.length - next.length) >= 6 || !next.startsWith(previous);
}
