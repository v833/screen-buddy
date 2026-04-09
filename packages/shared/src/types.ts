export type FocusedRegionType = "movie_subtitle" | "chat_input" | "general";

export type ResponseType = "bubble" | "chat";

export type CompanionTone = "playful" | "gentle" | "excited" | "teasing";

export type CompanionAnimation = "idle" | "talk" | "happy" | "surprised";

export type AssistantIntent =
  | "comment_on_movie"
  | "react_to_typing"
  | "stay_silent";

export interface ObservationSnapshot {
  id: string;
  timestamp: string;
  activeApp: string;
  screenSummaryImage: string;
  ocrText: string;
  focusedRegionType: FocusedRegionType;
  contextWindow: string[];
  spoilerMode: boolean;
  frameHash: string;
}

export interface CompanionResponse {
  shouldRespond: boolean;
  responseType: ResponseType;
  text: string;
  tone: CompanionTone;
  animation: CompanionAnimation;
  cooldownMs: number;
  intent: AssistantIntent;
}

export interface PermissionState {
  screenRecording: "granted" | "denied" | "unknown";
  accessibility: "granted" | "denied" | "unknown";
  microphone: "granted" | "denied" | "unknown";
}

export interface AssistantSettings {
  observeEnabled: boolean;
  spoilerMode: boolean;
  excludedApps: string[];
  captureIntervalMs: number;
  personaStyle: string;
  live2dModelJsonPath: string | null;
}

export interface AppStatus {
  observing: boolean;
  activeApp: string;
  focusedRegionType: FocusedRegionType;
  lastObservationAt: string | null;
  lastResponse: CompanionResponse | null;
  lowFrequencyMode: boolean;
  permissions: PermissionState;
}

export interface HelperPermissionResponse {
  permissions: PermissionState;
  frontmostApp: string;
}

export interface OCRResult {
  text: string;
  confidence: number;
}
