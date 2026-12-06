import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Tauri 2 默认开发配置：固定端口 1420，与 src-tauri/tauri.conf.json 的 devUrl 对应。
const host = process.env.TAURI_DEV_HOST;

export default defineConfig(async () => ({
  plugins: [react()],

  // Vite 默认会在启动时清屏；Tauri 不需要这个行为。
  clearScreen: false,

  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 告诉 Vite 忽略 Rust 源码的变动，避免无谓的刷新。
      ignored: ["**/src-tauri/**"],
    },
  },
}));
