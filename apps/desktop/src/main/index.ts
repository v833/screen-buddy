import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";

import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  Tray,
  nativeImage,
  shell,
} from "electron";
import { randomUUID } from "node:crypto";

import type {
  AppStatus,
  AssistantSettings,
  CompanionAnimation,
  CompanionResponse,
  ObservationSnapshot,
} from "@screen-buddy/shared";

import { AssistantCoordinator } from "./assistant";
import { ObservationEngine } from "./capture";
import { getHelperBinaryPath, getPermissionsStatus } from "./helper";
import { defaultStatus, settingsStore } from "./store";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

let dashboardWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let observationTimer: NodeJS.Timeout | null = null;
let latestObservation: ObservationSnapshot | null = null;
let helperAvailable = false;
let transcript: Array<{
  id: string;
  role: "assistant" | "system";
  text: string;
  timestamp: string;
}> = [];
let appStatus: AppStatus = { ...defaultStatus };

const assistant = new AssistantCoordinator();
const observationEngine = new ObservationEngine(getSettings);

function logMain(message: string, payload?: Record<string, unknown>): void {
  const prefix = "[main]";
  if (payload) {
    console.info(prefix, message, payload);
    return;
  }

  console.info(prefix, message);
}

function getSettings(): AssistantSettings {
  return settingsStore.get("settings");
}

function setSettings(nextSettings: AssistantSettings): void {
  settingsStore.set("settings", nextSettings);
}

function createDashboardWindow(): BrowserWindow {
  const preload = resolvePreloadScriptPath();
  const window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1080,
    minHeight: 720,
    titleBarStyle: "hiddenInset",
    backgroundColor: "#f3efe3",
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    window.loadURL(
      `${new URL("src/renderer/index.html", process.env.ELECTRON_RENDERER_URL).toString()}#`,
    );
  } else {
    window.loadFile(join(__dirname, "../renderer/index.html"));
  }
  window.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url).catch(() => undefined);
    return { action: "deny" };
  });

  return window;
}

function createOverlayWindow(): BrowserWindow {
  const preload = resolvePreloadScriptPath();
  const window = new BrowserWindow({
    width: 320,
    height: 360,
    x: 40,
    y: 80,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    hasShadow: false,
    skipTaskbar: true,
    focusable: true,
    alwaysOnTop: true,
    fullscreenable: false,
    backgroundColor: "#00000000",
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  if (process.env.ELECTRON_RENDERER_URL) {
    window.loadURL(
      `${new URL("src/renderer/index.html", process.env.ELECTRON_RENDERER_URL).toString()}#overlay`,
    );
  } else {
    window.loadFile(join(__dirname, "../renderer/index.html"), { hash: "overlay" });
  }
  return window;
}

function createTrayIcon(): Electron.NativeImage {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
      <rect width="64" height="64" rx="20" fill="#2d6a4f"/>
      <circle cx="32" cy="26" r="14" fill="#f4d58d"/>
      <rect x="18" y="40" width="28" height="10" rx="5" fill="#fefae0"/>
    </svg>
  `.trim();

  return nativeImage.createFromDataURL(
    `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`,
  );
}

function refreshTray(): void {
  if (!tray) {
    return;
  }

  const observing = getSettings().observeEnabled;
  const menu = Menu.buildFromTemplate([
    {
      label: observing ? "Pause observation" : "Resume observation",
      click: () => {
        updateSettings({ observeEnabled: !observing });
      },
    },
    {
      label: "Open dashboard",
      click: () => {
        dashboardWindow?.show();
      },
    },
    {
      label: "Quit",
      click: () => {
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(`Screen Buddy · ${observing ? "Observing" : "Paused"}`);
}

function resolvePreloadScriptPath(): string {
  const candidates = [
    join(__dirname, "../preload/index.mjs"),
    join(__dirname, "../preload/index.js"),
    join(process.cwd(), "apps/desktop/out/preload/index.mjs"),
    join(process.cwd(), "apps/desktop/out/preload/index.js"),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  return candidates[0];
}

function broadcastStatus(): void {
  const payload = {
    status: appStatus,
    observation: latestObservation,
    transcript,
    settings: getSettings(),
    helperAvailable,
  };

  dashboardWindow?.webContents.send("status:updated", payload);
  overlayWindow?.webContents.send("status:updated", payload);
}

function addTranscript(role: "assistant" | "system", text: string): void {
  transcript = [
    ...transcript,
    {
      id: randomUUID(),
      role,
      text,
      timestamp: new Date().toISOString(),
    },
  ].slice(-20);
}

function createManualFallbackResponse(
  observation: ObservationSnapshot | null,
): CompanionResponse {
  if (!observation) {
    return {
      shouldRespond: true,
      responseType: "bubble",
      text: "我已经准备好了，先给我一点屏幕内容，我就开始接话。",
      tone: "gentle",
      animation: "idle",
      cooldownMs: 4000,
      intent: "react_to_typing",
    };
  }

  if (observation.focusedRegionType === "movie_subtitle") {
    return {
      shouldRespond: true,
      responseType: "bubble",
      text: observation.ocrText.trim()
        ? `这段我接住了，氛围已经开始往上走。`
        : `先让我盯一会儿画面，马上给你吐槽版陪看。`,
      tone: "excited",
      animation: "surprised",
      cooldownMs: 4000,
      intent: "comment_on_movie",
    };
  }

  if (observation.focusedRegionType === "chat_input") {
    return {
      shouldRespond: true,
      responseType: "bubble",
      text: observation.ocrText.trim()
        ? `这句已经有味道了，我可以继续帮你顺一下语气。`
        : `你开始打字时喊我一声，我会跟着你的输入一起接话。`,
      tone: "teasing",
      animation: "talk",
      cooldownMs: 4000,
      intent: "react_to_typing",
    };
  }

  return {
    shouldRespond: true,
    responseType: "bubble",
    text: observation.ocrText.trim()
      ? `我看到了，想继续的话再点一次，我会接着这一幕往下聊。`
      : `我在看着呢，先给我一点更明确的屏幕内容，我就开始互动。`,
    tone: "gentle",
    animation: "talk",
    cooldownMs: 4000,
    intent: "react_to_typing",
  };
}

function ensureVisibleManualResponse(
  response: CompanionResponse | null,
  observation: ObservationSnapshot | null,
): CompanionResponse {
  if (response && response.shouldRespond && response.text.trim()) {
    return response;
  }

  return createManualFallbackResponse(observation);
}

function createAutomaticFallbackResponse(
  observation: ObservationSnapshot,
): CompanionResponse {
  if (observation.focusedRegionType === "movie_subtitle") {
    return {
      shouldRespond: true,
      responseType: "bubble",
      text: observation.ocrText.trim()
        ? "这一段我还在跟着看，气氛已经被你屏幕里的节奏带起来了。"
        : "我还在盯着这一幕，等画面再给我一点信息我就继续接。 ",
      tone: "gentle",
      animation: "talk",
      cooldownMs: 12000,
      intent: "comment_on_movie",
    };
  }

  if (observation.focusedRegionType === "chat_input") {
    return {
      shouldRespond: true,
      responseType: "bubble",
      text: observation.ocrText.trim()
        ? "这会儿我还跟得上你的思路，要不要继续让我陪你润下一句。"
        : "你一继续打字，我就继续跟着你接话。",
      tone: "teasing",
      animation: "talk",
      cooldownMs: 12000,
      intent: "react_to_typing",
    };
  }

  return {
    shouldRespond: true,
    responseType: "bubble",
    text: observation.ocrText.trim()
      ? "我还在关注这一屏内容，下一波我会接着现在的话题继续聊。"
      : "我还在看着呢，等屏幕内容再明确一点我会继续互动。",
    tone: "gentle",
    animation: "talk",
    cooldownMs: 12000,
    intent: "react_to_typing",
  };
}

async function runAssistantCycle(force = false): Promise<void> {
  const settings = getSettings();
  const permissions = await getPermissionsStatus();

  appStatus = {
    ...appStatus,
    observing: settings.observeEnabled,
    permissions: permissions.permissions,
    activeApp: permissions.frontmostApp,
    lowFrequencyMode: observationEngine.getLowFrequencyMode(),
  };

  if (!settings.observeEnabled) {
    logMain("observation skipped because observeEnabled=false");
    broadcastStatus();
    return;
  }

  const captureResult = await observationEngine.captureObservation();

  if (!captureResult.observation) {
    logMain("capture produced no observation", {
      skippedByPrivacy: captureResult.metrics.skippedByPrivacy,
      activeApp: permissions.frontmostApp,
    });
    latestObservation = null;
    broadcastStatus();
    return;
  }

  latestObservation = captureResult.observation;
  appStatus = {
    ...appStatus,
    activeApp: captureResult.observation.activeApp,
    focusedRegionType: captureResult.observation.focusedRegionType,
    lastObservationAt: captureResult.observation.timestamp,
  };

  logMain("captured observation", {
    observationId: captureResult.observation.id,
    activeApp: captureResult.observation.activeApp,
    region: captureResult.observation.focusedRegionType,
    ocrPreview: captureResult.observation.ocrText.slice(0, 120),
    differenceScore: Number(captureResult.metrics.differenceScore.toFixed(4)),
    textChanged: captureResult.metrics.textChanged,
  });

  const queryDecision = observationEngine.getQueryDecision(captureResult.metrics);

  if (!force && !queryDecision.shouldQuery) {
    logMain("skipping model call", {
      reason: queryDecision.reason,
      elapsedSinceLastResponseMs: queryDecision.elapsedSinceResponseMs,
      minimumGapMs: queryDecision.minimumGapMs,
    });
    broadcastStatus();
    return;
  }

  logMain("calling assistant", {
    force,
    reason: force ? "manual_or_forced" : queryDecision.reason,
    elapsedSinceLastResponseMs: queryDecision.elapsedSinceResponseMs,
  });
  const response = await assistant.generateResponse(captureResult.observation, settings);
  const visibleResponse =
    !response.shouldRespond && observationEngine.shouldForceVisibleResponse()
      ? createAutomaticFallbackResponse(captureResult.observation)
      : response;
  observationEngine.recordAssistantResponse(visibleResponse.shouldRespond);

  if (response !== visibleResponse) {
    logMain("converted silent response into timed fallback", {
      activeApp: captureResult.observation.activeApp,
      region: captureResult.observation.focusedRegionType,
    });
  }

  if (visibleResponse.shouldRespond) {
    await handleAssistantResponse(visibleResponse);
  }

  logMain("assistant cycle finished", {
    shouldRespond: visibleResponse.shouldRespond,
    intent: visibleResponse.intent,
    cooldownMs: visibleResponse.cooldownMs,
    textPreview: visibleResponse.text.slice(0, 120),
  });

  appStatus = {
    ...appStatus,
    lastResponse: visibleResponse,
    lowFrequencyMode: observationEngine.getLowFrequencyMode(),
  };

  broadcastStatus();
  restartObservationLoop();
}

async function handleAssistantResponse(
  response: CompanionResponse,
): Promise<void> {
  appStatus = {
    ...appStatus,
    lastResponse: response,
  };

  addTranscript("assistant", response.text);
  overlayWindow?.webContents.send("overlay:animate", response.animation);
  overlayWindow?.webContents.send("overlay:bubble", response.text);
  logMain("sent overlay response", {
    animation: response.animation,
    textPreview: response.text.slice(0, 120),
  });
}

function restartObservationLoop(): void {
  if (observationTimer) {
    clearInterval(observationTimer);
  }

  observationTimer = setInterval(() => {
    void runAssistantCycle();
  }, observationEngine.getSuggestedInterval());
}

function updateSettings(partial: Partial<AssistantSettings>): AssistantSettings {
  const nextSettings = {
    ...getSettings(),
    ...partial,
  };
  setSettings(nextSettings);
  appStatus = {
    ...appStatus,
    observing: nextSettings.observeEnabled,
  };
  refreshTray();
  broadcastStatus();
  restartObservationLoop();
  return nextSettings;
}

function registerIpc(): void {
  ipcMain.handle("app:bootstrap", async () => {
    const helperPath = await getHelperBinaryPath();
    helperAvailable = Boolean(helperPath);
    appStatus = {
      ...appStatus,
      permissions: (await getPermissionsStatus()).permissions,
      observing: getSettings().observeEnabled,
    };

    return {
      status: appStatus,
      settings: getSettings(),
      observation: latestObservation,
      transcript,
      helperAvailable,
    };
  });

  ipcMain.handle("permissions:getStatus", async () => getPermissionsStatus());
  ipcMain.handle("capture:getObservation", async () => {
    const captureResult = await observationEngine.captureObservation();
    latestObservation = captureResult.observation;
    if (latestObservation) {
      appStatus = {
        ...appStatus,
        activeApp: latestObservation.activeApp,
        focusedRegionType: latestObservation.focusedRegionType,
        lastObservationAt: latestObservation.timestamp,
      };
    }
    broadcastStatus();
    return captureResult.observation;
  });
  ipcMain.handle("assistant:generateResponse", async () => {
    if (!latestObservation) {
      const captureResult = await observationEngine.captureObservation();
      latestObservation = captureResult.observation;

      if (latestObservation) {
        appStatus = {
          ...appStatus,
          activeApp: latestObservation.activeApp,
          focusedRegionType: latestObservation.focusedRegionType,
          lastObservationAt: latestObservation.timestamp,
        };
      }
    }

    const response = latestObservation
      ? await assistant.generateResponse(latestObservation, getSettings())
      : null;
    const visibleResponse = ensureVisibleManualResponse(response, latestObservation);

    await handleAssistantResponse(visibleResponse);
    appStatus = {
      ...appStatus,
      lastResponse: visibleResponse,
    };
    broadcastStatus();
    return visibleResponse;
  });
  ipcMain.handle("tts:speak", async (_event, text: string) => {
    void text;
    return false;
  });
  ipcMain.handle(
    "overlay:playAnimation",
    async (_event, animation: CompanionAnimation) => {
      overlayWindow?.webContents.send("overlay:animate", animation);
      return true;
    },
  );
  ipcMain.handle(
    "settings:update",
    async (_event, partial: Partial<AssistantSettings>) => updateSettings(partial),
  );
}

app.whenReady().then(async () => {
  helperAvailable = Boolean(await getHelperBinaryPath());
  dashboardWindow = createDashboardWindow();
  overlayWindow = createOverlayWindow();
  tray = new Tray(createTrayIcon());

  refreshTray();
  registerIpc();
  restartObservationLoop();
  await runAssistantCycle();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      dashboardWindow = createDashboardWindow();
      overlayWindow = createOverlayWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
