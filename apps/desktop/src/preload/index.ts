import { contextBridge, ipcRenderer } from "electron";

import type {
  AppStatus,
  AssistantSettings,
  CompanionAnimation,
  CompanionResponse,
  HelperPermissionResponse,
  ObservationSnapshot,
} from "@screen-buddy/shared";

export interface RendererBootstrap {
  status: AppStatus;
  settings: AssistantSettings;
  observation: ObservationSnapshot | null;
  transcript: Array<{
    id: string;
    role: "assistant" | "system";
    text: string;
    timestamp: string;
  }>;
  helperAvailable: boolean;
}

const api = {
  bootstrap: (): Promise<RendererBootstrap> => ipcRenderer.invoke("app:bootstrap"),
  getPermissions: (): Promise<HelperPermissionResponse> =>
    ipcRenderer.invoke("permissions:getStatus"),
  captureObservation: (): Promise<ObservationSnapshot | null> =>
    ipcRenderer.invoke("capture:getObservation"),
  generateResponse: (): Promise<CompanionResponse | null> =>
    ipcRenderer.invoke("assistant:generateResponse"),
  playAnimation: (animation: CompanionAnimation): Promise<boolean> =>
    ipcRenderer.invoke("overlay:playAnimation", animation),
  updateSettings: (
    partial: Partial<AssistantSettings>,
  ): Promise<AssistantSettings> => ipcRenderer.invoke("settings:update", partial),
  onStatusUpdate: (listener: (payload: RendererBootstrap) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: RendererBootstrap) =>
      listener(payload);
    ipcRenderer.on("status:updated", handler);
    return () => ipcRenderer.off("status:updated", handler);
  },
  onBubble: (listener: (text: string) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: string) =>
      listener(payload);
    ipcRenderer.on("overlay:bubble", handler);
    return () => ipcRenderer.off("overlay:bubble", handler);
  },
  onAnimation: (listener: (animation: CompanionAnimation) => void): (() => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: CompanionAnimation) =>
      listener(payload);
    ipcRenderer.on("overlay:animate", handler);
    return () => ipcRenderer.off("overlay:animate", handler);
  },
};

contextBridge.exposeInMainWorld("screenBuddy", api);

export type ScreenBuddyApi = typeof api;
