import Store from "electron-store";

import type { AppStatus, AssistantSettings } from "@screen-buddy/shared";

export interface PersistedState {
  settings: AssistantSettings;
}

export const defaultSettings: AssistantSettings = {
  observeEnabled: true,
  spoilerMode: false,
  excludedApps: [
    "1password",
    "system settings",
    "keychain access",
    "wallet",
    "bank",
    "authy",
  ],
  captureIntervalMs: 2000,
  personaStyle: "Playful but considerate desktop companion",
  live2dModelJsonPath:
    process.env.LIVE2D_MODEL_JSON ?? "/live2d/Haru/Haru.model3.json",
};

export const defaultStatus: AppStatus = {
  observing: true,
  activeApp: "Unknown",
  focusedRegionType: "general",
  lastObservationAt: null,
  lastResponse: null,
  lowFrequencyMode: false,
  permissions: {
    screenRecording: "unknown",
    accessibility: "unknown",
    microphone: "unknown",
  },
};

export const settingsStore = new Store<PersistedState>({
  name: "screen-buddy-settings",
  defaults: {
    settings: defaultSettings,
  },
});
