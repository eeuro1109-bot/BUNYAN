import { defineConfig } from "vite";
import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

export default defineConfig(({ command }) => ({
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
