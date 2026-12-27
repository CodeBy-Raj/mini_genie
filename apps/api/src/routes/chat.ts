import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { stepCountIs, streamText } from "ai";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { createMcpToolBridge } from "../agent/mcpTools.js";
import { buildGenieSystemPrompt } from "../agent/prompt.js";
import { requireAuth } from "../lib/auth.js";

export const chatRouter = Router();

const ChatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      }),
    )
    .min(1),
});

const CART_MUTATING_TOOLS = new Set(["add_to_cart", "place_order"]);

function writeSseEvent(res: Response, event: string, data: unknown): void {
  if (res.writableEnded) return;
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

chatRouter.post("/", requireAuth, async (req: Request, res: Response, next) => {
  let parsed: z.infer<typeof ChatRequestSchema>;
  try {
    parsed = ChatRequestSchema.parse(req.body);
  } catch (err) {
    next(err);
    return;
  }

  const authHeader = req.headers.authorization!;
  const user = req.user!;

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  let bridge: Awaited<ReturnType<typeof createMcpToolBridge>> | null = null;

  try {
    bridge = await createMcpToolBridge(authHeader);
    const modelId = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const googleProvider = createGoogleGenerativeAI({
      apiKey:
        process.env.GEMINI_API_KEY ||
        process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    });

    const result = streamText({
      model: googleProvider(modelId),
      system: buildGenieSystemPrompt(user),
      messages: parsed.messages,
      tools: bridge.tools,
      stopWhen: stepCountIs(8),
    });

    for await (const part of result.fullStream) {
      if (res.closed) break;

      switch (part.type) {
        case "text-delta":
          writeSseEvent(res, "text", { delta: part.text });
          break;
        case "tool-call":
          writeSseEvent(res, "tool_call", {
            toolCallId: part.toolCallId,
            toolName: part.toolName,
            args: part.input,
          });
          break;
        case "tool-result": {
          const output = part.output as
            | { isError?: boolean; result?: unknown }
            | undefined;
          const isError = Boolean(output?.isError);
          const toolResult =
            output && "result" in output ? output.result : part.output;

          writeSseEvent(res, "tool_result", {
            toolCallId: part.toolCallId,
            toolName: part.toolName,
            result: toolResult,
            isError,
          });

          if (!isError && CART_MUTATING_TOOLS.has(part.toolName)) {
            writeSseEvent(res, "cart_updated", {});
          }
          break;
        }
        case "tool-error":
          writeSseEvent(res, "tool_result", {
            toolCallId: part.toolCallId,
            toolName: part.toolName,
            result: {
              ok: false,
              error: {
                message:
                  part.error instanceof Error
                    ? part.error.message
                    : String(part.error),
              },
            },
            isError: true,
          });
          break;
        case "error": {
          const msg =
            part.error instanceof Error
              ? part.error.message
              : "Model streaming error";
          writeSseEvent(res, "error", { message: msg });
          break;
        }
      }
    }

    writeSseEvent(res, "done", {});
  } catch (err) {
    console.error("Error in /api/chat:", err);
    const message =
      err instanceof Error ? err.message : "Failed to process chat request";
    writeSseEvent(res, "error", { message });
  } finally {
    await bridge?.close().catch(() => undefined);
    if (!res.writableEnded) {
      res.end();
    }
  }
});
