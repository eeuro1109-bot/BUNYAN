import {
  request,
  instructions,
  content,
  tokens,
  type Factory,
} from "./protocol.ts";
const root = "https://api.openai.com/v1/";
export const openai: Factory = (model, key) => {
  const headers = { Authorization: "Bearer " + key };
  return {
    name: "openai",
    model,
    external: true,
    async health(ctx) {
      const meta = await request<{ id: string }>(
        ctx,
        root + "models/" + encodeURIComponent(model),
        headers,
      );
      return meta.id === model ? "unverified" : "invalid";
    },
    async extract({ image, page, maxTokens, context }, ctx) {
      const body = await request<{
        status: string;
        output?: Array<{
          type: string;
          content?: Array<{ type: string; text?: string }>;
        }>;
        usage?: {
          input_tokens: number;
          output_tokens: number;
          input_tokens_details?: { cached_tokens: number };
        };
      }>(ctx, root + "responses", headers, {
        model,
        store: false,
        instructions,
        max_output_tokens: maxTokens,
        text: { format: { type: "json_object" } },
        input: [
          {
            role: "user",
            content: [
              {
                type: "input_text",
                text: "Extract page " + page + " as JSON. " + context,
              },
              {
                type: "input_image",
                image_url: "data:image/png;base64," + image,
                detail: "high",
              },
            ],
          },
        ],
      });
      ctx.usage = {
        input: tokens(body.usage?.input_tokens),
        output: tokens(body.usage?.output_tokens),
        special: !!body.usage?.input_tokens_details?.cached_tokens,
      };
      const texts = body.output
        ?.filter((x) => x.type === "message")
        .flatMap((x) => x.content ?? []);
      return content(
        body.status === "completed" &&
          texts?.length === 1 &&
          texts[0]?.type === "output_text"
          ? texts[0].text
          : null,
      );
    },
  };
};
