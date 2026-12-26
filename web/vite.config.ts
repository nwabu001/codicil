import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Cross-origin isolation lets the browser run Zama's encryption on several threads.
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  plugins: [react()],
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@zama-fhe/sdk", "@fhevm/sdk"] },
  build: { target: "es2023" },
  // deploy.html, a development page, reads the compiled contract from ../contracts.
  server: { headers, fs: { allow: [".."] } },
  preview: { headers },
});
