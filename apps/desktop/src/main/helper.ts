import { access } from "node:fs/promises";
import { constants } from "node:fs";
import { execFile } from "node:child_process";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

import { app, systemPreferences } from "electron";

import type { HelperPermissionResponse, OCRResult, PermissionState } from "@screen-buddy/shared";

const execFileAsync = promisify(execFile);

async function fileExists(pathname: string): Promise<boolean> {
  try {
    await access(pathname, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

export async function getHelperBinaryPath(): Promise<string | null> {
  const devPath = resolve(
    process.cwd(),
    "native/macos-helper/.build/release/MacOSHelper",
  );
  const bundledPath = join(process.resourcesPath, "MacOSHelper");
  const candidates = [devPath, bundledPath];

  for (const candidate of candidates) {
    if (await fileExists(candidate)) {
      return candidate;
    }
  }

  return null;
}

async function getFrontmostAppFallback(): Promise<string> {
  try {
    const { stdout } = await execFileAsync("osascript", [
      "-e",
      'tell application "System Events" to get name of first application process whose frontmost is true',
    ]);
    return stdout.trim() || "Unknown";
  } catch {
    return "Unknown";
  }
}

function mapMediaAccessStatus(status: string): PermissionState[keyof PermissionState] {
  switch (status) {
    case "granted":
      return "granted";
    case "denied":
    case "restricted":
      return "denied";
    default:
      return "unknown";
  }
}

async function runHelperJson<T>(args: string[]): Promise<T | null> {
  const helperPath = await getHelperBinaryPath();

  if (!helperPath) {
    return null;
  }

  try {
    const { stdout } = await execFileAsync(helperPath, args);
    return JSON.parse(stdout) as T;
  } catch {
    return null;
  }
}

export async function getPermissionsStatus(): Promise<HelperPermissionResponse> {
  const helperResult = await runHelperJson<HelperPermissionResponse>(["status"]);

  if (helperResult) {
    return helperResult;
  }

  return {
    permissions: {
      screenRecording: mapMediaAccessStatus(
        systemPreferences.getMediaAccessStatus("screen"),
      ),
      accessibility: "unknown",
      microphone: mapMediaAccessStatus(
        systemPreferences.getMediaAccessStatus("microphone"),
      ),
    },
    frontmostApp: await getFrontmostAppFallback(),
  };
}

export async function performOCR(imagePath: string): Promise<OCRResult> {
  const helperResult = await runHelperJson<OCRResult>(["ocr", "--image", imagePath]);

  if (helperResult) {
    return helperResult;
  }

  return {
    text: "",
    confidence: 0,
  };
}

export async function speakText(text: string): Promise<void> {
  if (!text.trim()) {
    return;
  }

  const helperPath = await getHelperBinaryPath();

  if (helperPath) {
    await execFileAsync(helperPath, ["speak", "--text", text]);
    return;
  }

  if (app.isPackaged) {
    return;
  }

  try {
    await execFileAsync("say", [text]);
  } catch {
    // Ignore local TTS failures so the assistant can continue in silent mode.
  }
}
