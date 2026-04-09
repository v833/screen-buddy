import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import * as PIXI from "pixi.js";

import type { CompanionAnimation } from "@screen-buddy/shared";

interface Live2DAvatarProps {
  animation: CompanionAnimation;
  live2dModelJsonPath: string | null;
  fallback: ReactNode;
}

const BUILTIN_MODEL = "/live2d/Haru/Haru.model3.json";

type Live2DModelInstance = PIXI.Container & {
  anchor: {
    set: (x: number, y?: number) => void;
  };
  scale: {
    set: (x: number, y?: number) => void;
  };
  x: number;
  y: number;
  destroy: () => void;
  getLocalBounds: () => { width: number; height: number };
  motion: (group: string, index?: number) => Promise<boolean>;
  expression: (id?: number | string) => Promise<boolean>;
};

type Live2DModule = {
  Live2DModel: {
    from: (
      source: string,
      options?: { autoInteract?: boolean },
    ) => Promise<Live2DModelInstance>;
    registerTicker: (tickerClass: typeof PIXI.Ticker) => void;
  };
};

async function ensureCubismCore(): Promise<void> {
  if ("Live2DCubismCore" in window) {
    return;
  }

  const existing = document.querySelector<HTMLScriptElement>(
    'script[data-live2d-core="cubism"]',
  );

  if (existing) {
    await new Promise<void>((resolve, reject) => {
      if ("Live2DCubismCore" in window) {
        resolve();
        return;
      }

      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => reject(new Error("Failed to load Cubism Core")),
        { once: true },
      );
    });
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/vendor/live2dcubismcore.min.js";
    script.async = true;
    script.dataset.live2dCore = "cubism";
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener(
      "error",
      () => reject(new Error("Failed to load Cubism Core")),
      { once: true },
    );
    document.head.appendChild(script);
  });
}

function resolveModelPath(modelPath: string | null): string {
  if (!modelPath) {
    return BUILTIN_MODEL;
  }

  if (
    modelPath.startsWith("/live2d/") ||
    modelPath.startsWith("http://") ||
    modelPath.startsWith("https://") ||
    modelPath.startsWith("file://")
  ) {
    return modelPath;
  }

  return BUILTIN_MODEL;
}

async function triggerModelAnimation(
  model: Live2DModelInstance,
  animation: CompanionAnimation,
): Promise<void> {
  if (animation === "talk") {
    await model.expression("F01").catch(() => false);
    await model.motion("TapBody", 0).catch(() => false);
    return;
  }

  if (animation === "happy") {
    await model.expression("F03").catch(() => false);
    await model.motion("TapBody", 2).catch(() => false);
    return;
  }

  if (animation === "surprised") {
    await model.expression("F06").catch(() => false);
    await model.motion("TapBody", 3).catch(() => false);
    return;
  }

  await model.expression("F02").catch(() => false);
  await model.motion("Idle", 0).catch(() => false);
}

export function Live2DAvatar({
  animation,
  live2dModelJsonPath,
  fallback,
}: Live2DAvatarProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const appRef = useRef<PIXI.Application | null>(null);
  const modelRef = useRef<Live2DModelInstance | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let disposed = false;

    const mount = async () => {
      const host = hostRef.current;

      if (!host) {
        return;
      }

      host.replaceChildren();
      setStatus("loading");

      const width = Math.max(220, host.clientWidth || 260);
      const height = Math.max(240, host.clientHeight || 280);

      const app = new PIXI.Application({
        width,
        height,
        backgroundAlpha: 0,
        antialias: true,
        autoStart: true,
      });

      appRef.current = app;
      host.appendChild(app.view as HTMLCanvasElement);
      (window as Window & typeof globalThis & { PIXI?: typeof PIXI }).PIXI = PIXI;

      try {
        await ensureCubismCore();
        const live2dModule = (await import(
          "pixi-live2d-display/cubism4"
        )) as Live2DModule;
        live2dModule.Live2DModel.registerTicker(PIXI.Ticker);
        const model = await live2dModule.Live2DModel.from(
          resolveModelPath(live2dModelJsonPath),
          {
          autoInteract: false,
          },
        );

        if (disposed) {
          model.destroy();
          app.destroy(true, { children: true });
          return;
        }

        modelRef.current = model;
        model.anchor.set(0.5, 0);

        const bounds = model.getLocalBounds();
        const scale = Math.min((width * 0.72) / bounds.width, (height * 0.9) / bounds.height);
        model.scale.set(scale);
        model.x = width / 2;
        model.y = height * 0.02;

        app.stage.addChild(model);
        await triggerModelAnimation(model, animation);
        setStatus("ready");
      } catch (error) {
        console.error("Failed to load Live2D avatar", error);
        setStatus("error");
      }
    };

    void mount();

    return () => {
      disposed = true;
      modelRef.current?.destroy();
      modelRef.current = null;
      appRef.current?.destroy(true, { children: true });
      appRef.current = null;
    };
  }, [live2dModelJsonPath]);

  useEffect(() => {
    if (!modelRef.current || status !== "ready") {
      return;
    }

    void triggerModelAnimation(modelRef.current, animation);
  }, [animation, status]);

  if (status === "error") {
    return <>{fallback}</>;
  }

  return (
    <div className="live2d-shell">
      <div ref={hostRef} className="live2d-canvas" />
      <div className={`live2d-badge ${status}`}>{status === "ready" ? "Live2D Haru" : "Loading Live2D..."}</div>
    </div>
  );
}
