import { useEffect, useState } from "react";

import type {
  AppStatus,
  AssistantSettings,
  CompanionAnimation,
  HelperPermissionResponse,
  ObservationSnapshot,
} from "@screen-buddy/shared";

import { FallbackAvatar } from "./components/FallbackAvatar";
import { Live2DAvatar } from "./components/Live2DAvatar";
import { StatusPill } from "./components/StatusPill";

interface TranscriptItem {
  id: string;
  role: "assistant" | "system";
  text: string;
  timestamp: string;
}

interface BootstrapPayload {
  status: AppStatus;
  settings: AssistantSettings;
  observation: ObservationSnapshot | null;
  transcript: TranscriptItem[];
  helperAvailable: boolean;
}

interface ScreenBuddyApiLike {
  bootstrap: () => Promise<BootstrapPayload>;
  getPermissions: () => Promise<HelperPermissionResponse>;
  captureObservation: () => Promise<ObservationSnapshot | null>;
  generateResponse: () => Promise<unknown>;
  playAnimation: (animation: CompanionAnimation) => Promise<boolean>;
  updateSettings: (
    partial: Partial<AssistantSettings>,
  ) => Promise<AssistantSettings>;
  onStatusUpdate: (listener: (payload: BootstrapPayload) => void) => () => void;
  onBubble: (listener: (text: string) => void) => () => void;
  onAnimation: (listener: (animation: CompanionAnimation) => void) => () => void;
}

const defaultPayload: BootstrapPayload = {
  status: {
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
  },
  settings: {
    observeEnabled: true,
    spoilerMode: false,
    excludedApps: [],
    captureIntervalMs: 2000,
    personaStyle: "Playful but considerate desktop companion",
    live2dModelJsonPath: "/live2d/Haru/Haru.model3.json",
  },
  observation: null,
  transcript: [],
  helperAvailable: false,
};

const fallbackApi: ScreenBuddyApiLike = {
  bootstrap: async () => defaultPayload,
  getPermissions: async () => ({
    permissions: defaultPayload.status.permissions,
    frontmostApp: defaultPayload.status.activeApp,
  }),
  captureObservation: async () => null,
  generateResponse: async () => null,
  playAnimation: async () => false,
  updateSettings: async (partial) => ({
    ...defaultPayload.settings,
    ...partial,
  }),
  onStatusUpdate: () => () => undefined,
  onBubble: () => () => undefined,
  onAnimation: () => () => undefined,
};

function formatTime(value: string | null): string {
  if (!value) {
    return "No capture yet";
  }

  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}

function isOverlayMode(): boolean {
  return window.location.hash === "#overlay";
}

export function App() {
  const screenBuddy = (window.screenBuddy as ScreenBuddyApiLike | undefined) ?? fallbackApi;
  const [payload, setPayload] = useState<BootstrapPayload>(defaultPayload);
  const [bubbleText, setBubbleText] = useState("");
  const [animation, setAnimation] = useState<CompanionAnimation>("idle");
  const [excludedInput, setExcludedInput] = useState("");
  const [preloadMissing, setPreloadMissing] = useState(() => !window.screenBuddy);

  useEffect(() => {
    void screenBuddy.bootstrap().then((data) => {
      setPayload(data as BootstrapPayload);
      setAnimation((data as BootstrapPayload).status.lastResponse?.animation ?? "idle");
      setPreloadMissing(!window.screenBuddy);
    });

    const disposeStatus = screenBuddy.onStatusUpdate((data) => {
      setPayload(data as BootstrapPayload);
      setAnimation((data as BootstrapPayload).status.lastResponse?.animation ?? "idle");
    });
    const disposeBubble = screenBuddy.onBubble((text) => {
      setBubbleText(text);
    });
    const disposeAnimation = screenBuddy.onAnimation((nextAnimation) => {
      setAnimation(nextAnimation);
    });

    return () => {
      disposeStatus();
      disposeBubble();
      disposeAnimation();
    };
  }, [screenBuddy]);

  useEffect(() => {
    setExcludedInput(payload.settings.excludedApps.join(", "));
  }, [payload.settings.excludedApps]);

  const lastResponseText = payload.status.lastResponse?.text ?? bubbleText;

  if (isOverlayMode()) {
    return (
      <main className="overlay-root">
        <div className="overlay-panel">
          <StatusPill
            label={payload.settings.observeEnabled ? "Observing" : "Paused"}
            active={payload.settings.observeEnabled}
          />
          {lastResponseText ? <div className="speech-bubble">{lastResponseText}</div> : null}
          <Live2DAvatar
            animation={animation}
            live2dModelJsonPath={payload.settings.live2dModelJsonPath}
            fallback={
              <FallbackAvatar
                animation={animation}
                live2dModelJsonPath={payload.settings.live2dModelJsonPath}
              />
            }
          />
        </div>
      </main>
    );
  }

  return (
    <main className="dashboard-shell">
      <section className="hero-card">
        <div>
          <p className="eyebrow">Screen Buddy MVP</p>
          <h1>桌面陪伴形象，按屏幕上下文实时互动</h1>
          <p className="hero-copy">
            Electron 负责桌面壳与悬浮窗，Swift helper 负责权限与前台应用信息，
            多模态模型把当前屏幕转成结构化动作，再驱动 Live2D 形象和文字弹窗。
          </p>
          {preloadMissing ? (
            <p className="error-banner">
              preload API 没有成功注入，当前界面处于降级模式。请重启应用；如果仍然存在，我会继续查主进程里的 preload 加载。
            </p>
          ) : null}
        </div>
        <div className="hero-actions">
          <button
            className="primary-button"
            onClick={() =>
              void screenBuddy.updateSettings({
                observeEnabled: !payload.settings.observeEnabled,
              })
            }
          >
            {payload.settings.observeEnabled ? "Pause observing" : "Resume observing"}
          </button>
          <button
            className="secondary-button"
            onClick={() => void screenBuddy.generateResponse()}
          >
            Trigger response
          </button>
        </div>
      </section>

      <section className="metrics-grid">
        <article className="glass-card">
          <div className="card-title-row">
            <h2>Status</h2>
            <StatusPill
              label={payload.settings.observeEnabled ? "Live" : "Paused"}
              active={payload.settings.observeEnabled}
            />
          </div>
          <dl className="metric-list">
            <div>
              <dt>Frontmost app</dt>
              <dd>{payload.status.activeApp}</dd>
            </div>
            <div>
              <dt>Focused region</dt>
              <dd>{payload.status.focusedRegionType}</dd>
            </div>
            <div>
              <dt>Last capture</dt>
              <dd>{formatTime(payload.status.lastObservationAt)}</dd>
            </div>
            <div>
              <dt>Frequency mode</dt>
              <dd>{payload.status.lowFrequencyMode ? "Low frequency" : "Normal"}</dd>
            </div>
          </dl>
        </article>

        <article className="glass-card">
          <div className="card-title-row">
            <h2>Permissions</h2>
            <StatusPill
              label={payload.helperAvailable ? "Helper built" : "Fallback mode"}
              active={payload.helperAvailable}
            />
          </div>
          <dl className="metric-list">
            <div>
              <dt>Screen recording</dt>
              <dd>{payload.status.permissions.screenRecording}</dd>
            </div>
            <div>
              <dt>Accessibility</dt>
              <dd>{payload.status.permissions.accessibility}</dd>
            </div>
            <div>
              <dt>Microphone</dt>
              <dd>{payload.status.permissions.microphone}</dd>
            </div>
          </dl>
        </article>

        <article className="glass-card avatar-card">
          <div className="card-title-row">
            <h2>Overlay Avatar</h2>
            <StatusPill label={animation} active />
          </div>
          <Live2DAvatar
            animation={animation}
            live2dModelJsonPath={payload.settings.live2dModelJsonPath}
            fallback={
              <FallbackAvatar
                animation={animation}
                live2dModelJsonPath={payload.settings.live2dModelJsonPath}
              />
            }
          />
        </article>
      </section>

      <section className="content-grid">
        <article className="glass-card">
          <div className="card-title-row">
            <h2>Latest observation</h2>
            <button
              className="ghost-button"
              onClick={() => void screenBuddy.captureObservation()}
            >
              Capture now
            </button>
          </div>
          {payload.observation ? (
            <div className="observation-stack">
              <img
                className="observation-image"
                src={payload.observation.screenSummaryImage}
                alt="Current screen observation"
              />
              <div className="observation-copy">
                <p>
                  <strong>OCR:</strong> {payload.observation.ocrText || "No text detected"}
                </p>
                <p>
                  <strong>Context window:</strong>{" "}
                  {payload.observation.contextWindow.join(" | ")}
                </p>
              </div>
            </div>
          ) : (
            <p className="empty-copy">
              当前没有可展示的 observation。若屏幕权限未给出，先在系统设置里允许录屏。
            </p>
          )}
        </article>

        <article className="glass-card">
          <div className="card-title-row">
            <h2>Companion transcript</h2>
            <StatusPill label="Text only" active />
          </div>
          <div className="transcript-list">
            {payload.transcript.length === 0 ? (
              <p className="empty-copy">角色还没开始说话，先让它观察一次屏幕。</p>
            ) : (
              payload.transcript
                .slice()
                .reverse()
                .map((item) => (
                  <article key={item.id} className={`transcript-item ${item.role}`}>
                    <p>{item.text}</p>
                    <time>{formatTime(item.timestamp)}</time>
                  </article>
                ))
            )}
          </div>
        </article>

        <article className="glass-card settings-card">
          <div className="card-title-row">
            <h2>Behavior settings</h2>
            <StatusPill
              label={payload.settings.spoilerMode ? "Spoilers on" : "Spoilers off"}
              active={payload.settings.spoilerMode}
            />
          </div>
          <form
            className="settings-form"
            onSubmit={(event) => {
              event.preventDefault();
              void screenBuddy.updateSettings({
                excludedApps: excludedInput
                  .split(",")
                  .map((item) => item.trim())
                  .filter(Boolean),
              });
            }}
          >
            <label>
              <span>Persona style</span>
              <textarea
                value={payload.settings.personaStyle}
                onChange={(event) =>
                  void screenBuddy.updateSettings({
                    personaStyle: event.target.value,
                  })
                }
              />
            </label>
            <label>
              <span>Excluded apps</span>
              <input
                value={excludedInput}
                onChange={(event) => setExcludedInput(event.target.value)}
                placeholder="1Password, System Settings, Keychain Access"
              />
            </label>
            <label className="inline-setting">
              <input
                type="checkbox"
                checked={payload.settings.spoilerMode}
                onChange={(event) =>
                  void screenBuddy.updateSettings({
                    spoilerMode: event.target.checked,
                  })
                }
              />
              <span>Allow spoiler-rich movie banter</span>
            </label>
            <label>
              <span>Capture interval (ms)</span>
              <input
                type="number"
                min={1500}
                step={500}
                value={payload.settings.captureIntervalMs}
                onChange={(event) =>
                  void screenBuddy.updateSettings({
                    captureIntervalMs: Number(event.target.value),
                  })
                }
              />
            </label>
            <button className="primary-button" type="submit">
              Save app blacklist
            </button>
          </form>
        </article>
      </section>
    </main>
  );
}
