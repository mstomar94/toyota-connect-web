import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { existsSync } from "node:fs";
import type { HtmlTagDescriptor } from "vite";

/** Optional local fonts preserve the installed appearance without broken asset references in a source-only clone. */
function localFontStyles(): HtmlTagDescriptor[] {
  const faces = [
    { file: "ToyotaType-Regular.ttf", weight: "400" },
    { file: "ToyotaType-Bold.ttf", weight: "600 900" },
  ]
    .filter((font) =>
      existsSync(new URL(`./public/assets/${font.file}`, import.meta.url)),
    )
    .map(
      (font) =>
        `@font-face{font-family:Toyota;src:url("/assets/${font.file}") format("truetype");font-style:normal;font-weight:${font.weight};font-display:swap}`,
    );
  return faces.length
    ? [
        {
          tag: "style",
          attrs: { "data-local-fonts": "" },
          children: faces.join(""),
          injectTo: "head-prepend",
        },
      ]
    : [];
}

/** Keep the local preview private and use the same React transform for tests. */
export default defineConfig({
  plugins: [
    react(),
    { name: "optional-local-fonts", transformIndexHtml: localFontStyles },
  ],
  server: {
    host: "127.0.0.1",
    proxy: { "/api": { target: "http://127.0.0.1:5174", changeOrigin: false } },
  },
  test: { environment: "node" },
});
