/// <reference types="vite/client" />

import type { ScreenBuddyApi } from "../preload/index";

declare global {
  interface Window {
    screenBuddy: ScreenBuddyApi;
  }
}

export {};
