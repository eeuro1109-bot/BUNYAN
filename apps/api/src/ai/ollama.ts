import { systemPrompt } from "../drawing-prompt.ts";
import { jsonSchema } from "../../../web/src/drawings/schema.ts";
import { request, content, tokens, type AIProvider } from "./protocol.ts";
const root = "http://127.0.0.1:11434/api/";
export function localVision(model: string): AIProvider {
  if (/[:.-]cloud(?:$|[-:])/i.test(model))
    throw Error("Local Ollama models only");
  return {
    name: "ollama",
    model,
    external: false,
    async health(ctx) {
      const meta = await request<{
        capabilities?: string[];
        remote_host?: string;
        remote_model?: string;
      }>(ctx, root + "show", {}, { model });
      if (meta.remote_host || meta.remote_model) return "unsupported";
      return Array.isArray(meta.capabilities) &&
        meta.capabilities.includes("vision")
        ? "ready"
        : "unsupported";
    },
    async extract({ image, page, maxTokens, context }, ctx) {
      const body = await request<{
        message?: { content?: string };
        prompt_eval_count?: number;
        eval_count?: number;
        done_reason?: string;
      }>(
        ctx,
        root + "chat",
        {},
        {
          model,
          stream: false,
          format: jsonSchema,
          options: { temperature: 0, num_predict: maxTokens },
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: "Page " + page + " " + context,
              images: [image],
            },
          ],
        },
      );
      ctx.usage = {
        input: tokens(body.prompt_eval_count),
        output: tokens(body.eval_count),
        special: false,
      };
      return content(
        body.done_reason === "length" ? null : body.message?.content,
      );
    },
  };
}
