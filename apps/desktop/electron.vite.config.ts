import { defineConfig, externalizeDepsPlugin, loadEnv } from "electron-vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

export default defineConfig(({ mode }) => {
  const workspaceRoot = resolve(__dirname, "../..");
  const appRoot = __dirname;

  // Load both workspace-level and app-level env files.
  // appRoot wins so apps/desktop/.env can override root .env.
  const workspaceEnv = loadEnv(mode, workspaceRoot, "");
  const appEnv = loadEnv(mode, appRoot, "");
  Object.assign(process.env, workspaceEnv, appEnv);

  return {
    main: {
      plugins: [externalizeDepsPlugin({ exclude: ["@screen-buddy/shared"] })],
      resolve: {
        alias: {
          "@screen-buddy/shared": resolve(__dirname, "../../packages/shared/src/index.ts"),
        },
      },
    },
    preload: {
      plugins: [externalizeDepsPlugin({ exclude: ["@screen-buddy/shared"] })],
      resolve: {
        alias: {
          "@screen-buddy/shared": resolve(__dirname, "../../packages/shared/src/index.ts"),
        },
      },
    },
    renderer: {
      publicDir: resolve(__dirname, "public"),
      build: {
        rollupOptions: {
          input: resolve(__dirname, "src/renderer/index.html"),
        },
      },
      resolve: {
        alias: {
          "@": resolve(__dirname, "src/renderer"),
          "@screen-buddy/shared": resolve(__dirname, "../../packages/shared/src/index.ts"),
        },
      },
      plugins: [react()],
      envDir: appRoot,
    },
  };
});
