import { parse } from "./dxf.ts";
self.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
  try {
    self.postMessage({ doc: parse(data) });
  } catch (e) {
    self.postMessage({
      error:
        e instanceof Error && /^(DXF|ASCII)/.test(e.message)
          ? e.message
          : "DXF invalid",
    });
  }
};
