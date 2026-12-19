import UTIF from "utif";
self.onmessage = async ({ data: { file, page } }) => {
  try {
    const bytes = await file.arrayBuffer(),
      ifd = UTIF.decode(bytes)[page - 1]!;
    const tag = (n: number) =>
      Number((ifd["t" + n] as number[] | undefined)?.[0]);
    const w = tag(256),
      h = tag(257);
    if (
      tag(284) === 2 ||
      ![0, 1, 2, 3].includes(tag(262)) ||
      !(w > 0 && h > 0 && w * h <= 4e7) ||
      tag(322) * tag(323) > 4e7 ||
      (ifd.t258 as number[] | undefined)?.some((x) => x > 16)
    )
      throw Error();
    UTIF.decodeImage(bytes, ifd);
    const pixels = UTIF.toRGBA8(ifd);
    const bitmap = await createImageBitmap(
      new ImageData(new Uint8ClampedArray(pixels), w, h),
    );
    self.postMessage(bitmap, { transfer: [bitmap] });
  } catch {
    self.postMessage(null);
  }
};
