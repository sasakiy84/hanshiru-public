import { basePath } from "./src/lib/server/base-path.js";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [sveltekit()],
  define: { "process.env.HANSHIRU_BASE_PATH": JSON.stringify(basePath) },
  server: {
    watch: {
      // アプリ外の大容量な実験環境を走査せず、dev server の起動を安定させる。
      ignored: ["**/layout-engine-playground/**", "**/.venv-vllm/**"],
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
  },
});
