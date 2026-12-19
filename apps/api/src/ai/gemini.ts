import {
  request,
  instructions,
  content,
  tokens,
  type Factory,
} from "./protocol.ts";
export const gemini: Factory = (model, key) => {
  const root =
    "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(model);
  const headers = { "x-goog-api-key": key };
  return {
    name: "gemini",
    model,
    external: true,
    async health(ctx) {
      const meta = await request<{
        name: string;
        supportedGenerationMethods?: string[];
        inputModalities?: string[];
      }>(ctx, root, headers);
      if (meta.name !== "models/" + model) return "invalid";
      if (!meta.supportedGenerationMethods?.includes("generateContent"))
        return "unsupported";
      return meta.inputModalities
        ? meta.inputModalities.includes("IMAGE")
          ? "ready"
          : "unsupported"
        : "unverified";
    },
    async extract({ image, page, maxTokens, context }, ctx) {
      const body = await request<{
        candidates?: Array<{
          finishReason: string;
          content?: { parts?: { text?: string; thought?: boolean }[] };
        }>;
        usageMetadata?: {
          promptTokenCount: number;
          candidatesTokenCount: number;
          thoughtsTokenCount?: number;
          cachedContentTokenCount?: number;
        };
      }>(ctx, root + ":generateContent", headers, {
        systemInstruction: { parts: [{ text: instructions }] },
        contents: [
          {
            role: "user",
            parts: [
              { text: "Page " + page + " " + context },
              { inlineData: { mimeType: "image/png", data: image } },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          maxOutputTokens: maxTokens,
          candidateCount: 1,
        },
      });
      const u = body.usageMetadata;
      ctx.usage = {
        input: tokens(u?.promptTokenCount),
        output: tokens(u?.candidatesTokenCount),
        special: !!(u?.thoughtsTokenCount || u?.cachedContentTokenCount),
      };
      const candidate = body.candidates?.[0];
      return content(
        candidate?.finishReason === "STOP"
          ? candidate.content?.parts
              ?.filter((x) => !x.thought)
              .map((x) => x.text)
              .join("")
          : null,
      );
    },
  };
};
