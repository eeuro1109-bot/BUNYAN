import { defineConfig } from "vite";
import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { createReadStream } from "node:fs";
import { dirname, join } from "node:path";

const resolve = createRequire(import.meta.url).resolve;
const assets = new Map<string, string>();
for (const [pkg, file, name] of [
  ["tesseract.js", "dist/worker.min.js", "worker.js"],
  ["tesseract.js", "dist/worker.min.js.LICENSE.txt", "worker-notices.txt"],
  ["tesseract.js", "LICENSE.md", "tesseract.txt"],
  ["tesseract.js-core", "LICENSE", "core.txt"],
  ["tesseract.js-core", "tesseract-core-lstm.wasm.js", "core.js"],
  ["utif", "LICENSE", "utif.txt"],
  ...["ara", "eng"].map((lang) => [
    "@tesseract.js-data/" + lang,
    "4.0.0_best_int/" + lang + ".traineddata.gz",
    lang + ".traineddata.gz",
  ]),
])
  assets.set(name!, join(dirname(resolve(pkg + "/package.json")), file!));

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
      name: "bunyan-local-ocr",
      configureServer(server) {
        server.middlewares.use("/ocr", (req, res, next) => {
          const file = assets.get(req.url?.slice(1) ?? "");
          if (!file) return next();
          res.setHeader(
            "Content-Type",
            file.endsWith(".js")
              ? "text/javascript"
              : "application/octet-stream",
          );
          createReadStream(file).on("error", next).pipe(res);
        });
      },
      async writeBundle({ dir }) {
        if (!dir) throw Error("Missing build directory");
        const dest = join(dir, "ocr");
        await mkdir(dest, { recursive: true });
        for (const [name, file] of assets)
          await copyFile(file, join(dest, name));
      },
    },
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
