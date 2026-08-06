import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [sveltekit()],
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
