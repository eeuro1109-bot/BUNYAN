import {
  request,
  instructions,
  content,
  tokens,
  type Factory,
} from "./protocol.ts";
const root = "https://api.anthropic.com/v1/";
export const anthropic: Factory = (model, key) => {
  const headers = { "x-api-key": key, "anthropic-version": "2023-06-01" };
  return {
    name: "anthropic",
    model,
    external: true,
    async health(ctx) {
      const meta = await request<{
        id: string;
        capabilities?: { image_input?: { supported: boolean } };
      }>(ctx, root + "models/" + encodeURIComponent(model), headers);
      if (!meta.id) return "invalid";
      const vision = meta.capabilities?.image_input?.supported;
      return vision === true
        ? "ready"
        : vision === false
          ? "unsupported"
          : "unverified";
    },
    async extract({ image, page, maxTokens, context }, ctx) {
      const body = await request<{
        stop_reason: string;
        content?: Array<{ type: string; text?: string }>;
        usage?: {
          input_tokens: number;
          output_tokens: number;
          cache_creation_input_tokens?: number;
          cache_read_input_tokens?: number;
        };
      }>(ctx, root + "messages", headers, {
        model,
        max_tokens: maxTokens,
        system: instructions,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: "image/png",
                  data: image,
                },
              },
              { type: "text", text: "Page " + page + " " + context },
            ],
          },
        ],
      });
      const u = body.usage;
      ctx.usage = {
        input: tokens(u?.input_tokens),
        output: tokens(u?.output_tokens),
        special: !!(
          u?.cache_creation_input_tokens || u?.cache_read_input_tokens
        ),
      };
      return content(
        body.stop_reason === "end_turn"
          ? body.content
              ?.filter((x) => x.type === "text")
              .map((x) => x.text)
              .join("")
          : null,
      );
    },
  };
};
