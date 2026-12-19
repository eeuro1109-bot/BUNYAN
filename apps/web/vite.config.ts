import { defineConfig } from "vite";
import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

function drawingOrigin(dev: boolean) {
  const value = process.env.DRAWING_API_ORIGIN?.trim();
  if (!value) return "";
  const url = new URL(value);
  if (
    value !== url.origin ||
    !(
      url.protocol === "https:" ||
      (dev &&
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname))
    )
  )
    throw Error("Invalid DRAWING_API_ORIGIN");
  return url.origin;
}

export default defineConfig(({ command }) => ({
  define: {
    __DRAWING_API_ORIGIN__: JSON.stringify(drawingOrigin(command === "serve")),
  },
  base: command === "build" ? "/BUNYAN/" : "/",
  plugins: [
    {
      name: "bunyan-static-design-guide",
      apply: "build",
      async writeBundle({ dir }) {
        // Pages serves real directory indexes without an SPA fallback.
        if (!dir) throw new Error("Missing build directory");
        const guide = join(dir, "design-system");
        await mkdir(guide, { recursive: true });
        await copyFile(join(dir, "index.html"), join(guide, "index.html"));
      },
    },
  ],
}));
