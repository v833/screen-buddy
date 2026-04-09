import { writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { desktopCapturer } from "electron";

import type { AssistantSettings, ObservationSnapshot } from "@screen-buddy/shared";

import {
  createFrameHash,
  createObservationId,
  hasMeaningfulTextChange,
  inferFocusedRegionType,
  sampleBitmapDifference,
  shouldExcludeApp,
} from "./heuristics";
import { getPermissionsStatus, performOCR } from "./helper";

export interface ObservationMetrics {
  differenceScore: number;
  textChanged: boolean;
  skippedByPrivacy: boolean;
}

export interface QueryDecision {
  shouldQuery: boolean;
  reason:
    | "privacy_skipped"
    | "forced_max_gap"
    | "text_changed"
    | "cooldown_active"
    | "frame_changed"
    | "frame_static";
  minimumGapMs: number;
  elapsedSinceResponseMs: number;
}

export interface ObservationCaptureResult {
  observation: ObservationSnapshot | null;
  metrics: ObservationMetrics;
}

async function writeTempImage(buffer: Buffer, suffix: string): Promise<string> {
  const filePath = join(tmpdir(), `screen-buddy-${Date.now()}-${suffix}.png`);
  await writeFile(filePath, buffer);
  return filePath;
}

async function ocrFromImage(image: Electron.NativeImage): Promise<string> {
  const tempPath = await writeTempImage(image.toPNG(), "ocr");

  try {
    const result = await performOCR(tempPath);
    return result.text.trim();
  } finally {
    await unlink(tempPath).catch(() => undefined);
  }
}

export class ObservationEngine {
  private previousBitmap: Buffer | null = null;
  private previousOcrText = "";
  private contextWindow: string[] = [];
  private lastMetrics: ObservationMetrics = {
    differenceScore: 1,
    textChanged: true,
    skippedByPrivacy: false,
  };
  private lowFrequencyMode = false;
  private silentCycles = 0;
  private lastResponseAt = 0;
  private readonly maxIdleBeforeForcedResponseMs = 60000;

  constructor(private readonly getSettings: () => AssistantSettings) {}

  getLowFrequencyMode(): boolean {
    return this.lowFrequencyMode;
  }

  getSuggestedInterval(): number {
    return this.lowFrequencyMode ? 6000 : this.getSettings().captureIntervalMs;
  }

  getLastMetrics(): ObservationMetrics {
    return this.lastMetrics;
  }

  getElapsedSinceLastResponseMs(): number {
    if (this.lastResponseAt === 0) {
      return Number.POSITIVE_INFINITY;
    }

    return Date.now() - this.lastResponseAt;
  }

  async captureObservation(): Promise<ObservationCaptureResult> {
    const settings = this.getSettings();
    const helperStatus = await getPermissionsStatus();
    const activeApp = helperStatus.frontmostApp || "Unknown";

    if (!settings.observeEnabled || shouldExcludeApp(activeApp, settings)) {
      this.lastMetrics = {
        differenceScore: 0,
        textChanged: false,
        skippedByPrivacy: true,
      };

      return {
        observation: null,
        metrics: this.lastMetrics,
      };
    }

    const sources = await desktopCapturer.getSources({
      thumbnailSize: {
        width: 1280,
        height: 720,
      },
      types: ["screen"],
    });

    const source = sources[0];
    const screenshot = source?.thumbnail;

    if (!screenshot || screenshot.isEmpty()) {
      this.lastMetrics = {
        differenceScore: 0,
        textChanged: false,
        skippedByPrivacy: false,
      };

      return {
        observation: null,
        metrics: this.lastMetrics,
      };
    }

    const size = screenshot.getSize();
    const lowerBand = screenshot.crop({
      x: 0,
      y: Math.max(0, Math.floor(size.height * 0.62)),
      width: size.width,
      height: Math.floor(size.height * 0.3),
    });

    const lowerBandText = await ocrFromImage(lowerBand);
    const bitmap = screenshot.toBitmap();
    const frameHash = createFrameHash(screenshot.toPNG());
    const differenceScore = sampleBitmapDifference(this.previousBitmap, bitmap);
    const textChanged = hasMeaningfulTextChange(this.previousOcrText, lowerBandText);
    const focusedRegionType = inferFocusedRegionType(activeApp, lowerBandText);

    this.contextWindow = [
      ...this.contextWindow,
      `${activeApp}: ${lowerBandText || "(no OCR text detected)"}`,
    ].slice(-5);

    const observation: ObservationSnapshot = {
      id: createObservationId(),
      timestamp: new Date().toISOString(),
      activeApp,
      screenSummaryImage: `data:image/png;base64,${screenshot.toPNG().toString("base64")}`,
      ocrText: lowerBandText,
      focusedRegionType,
      contextWindow: [...this.contextWindow],
      spoilerMode: settings.spoilerMode,
      frameHash,
    };

    this.previousBitmap = bitmap;
    this.previousOcrText = lowerBandText;
    this.lastMetrics = {
      differenceScore,
      textChanged,
      skippedByPrivacy: false,
    };

    return {
      observation,
      metrics: this.lastMetrics,
    };
  }

  getQueryDecision(metrics: ObservationMetrics): QueryDecision {
    const now = Date.now();
    const minimumGap = this.lowFrequencyMode ? 30000 : 15000;
    const elapsedSinceResponseMs =
      this.lastResponseAt === 0 ? Number.POSITIVE_INFINITY : now - this.lastResponseAt;

    if (metrics.skippedByPrivacy) {
      return {
        shouldQuery: false,
        reason: "privacy_skipped",
        minimumGapMs: minimumGap,
        elapsedSinceResponseMs,
      };
    }

    if (elapsedSinceResponseMs >= this.maxIdleBeforeForcedResponseMs) {
      return {
        shouldQuery: true,
        reason: "forced_max_gap",
        minimumGapMs: minimumGap,
        elapsedSinceResponseMs,
      };
    }

    if (metrics.textChanged) {
      return {
        shouldQuery: true,
        reason: "text_changed",
        minimumGapMs: minimumGap,
        elapsedSinceResponseMs,
      };
    }

    if (elapsedSinceResponseMs < minimumGap) {
      return {
        shouldQuery: false,
        reason: "cooldown_active",
        minimumGapMs: minimumGap,
        elapsedSinceResponseMs,
      };
    }

    if (metrics.differenceScore >= 0.015) {
      return {
        shouldQuery: true,
        reason: "frame_changed",
        minimumGapMs: minimumGap,
        elapsedSinceResponseMs,
      };
    }

    return {
      shouldQuery: false,
      reason: "frame_static",
      minimumGapMs: minimumGap,
      elapsedSinceResponseMs,
    };
  }

  shouldForceVisibleResponse(): boolean {
    return this.getElapsedSinceLastResponseMs() >= this.maxIdleBeforeForcedResponseMs;
  }

  recordAssistantResponse(shouldRespond: boolean): void {
    if (shouldRespond) {
      this.lastResponseAt = Date.now();
      this.silentCycles = 0;
      this.lowFrequencyMode = false;
      return;
    }

    this.silentCycles += 1;
    if (this.silentCycles >= 3) {
      this.lowFrequencyMode = true;
    }
  }
}
