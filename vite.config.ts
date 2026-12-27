import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// "preview" packt alles in eine einzige HTML-Datei, die ohne Tauri im Browser läuft.
export default defineConfig(({ mode }) => ({
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ["**/src-tauri/**"] } },
  plugins: mode === "preview" ? [viteSingleFile()] : [],
  build: { target: "es2022", chunkSizeWarningLimit: 1500, outDir: mode === "preview" ? "dist-preview" : "dist" },
}));
