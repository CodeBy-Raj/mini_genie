import cors from "cors";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { ZodError } from "zod";
import { authRouter, profileRouter } from "./routes/auth.js";
import { cartRouter } from "./routes/cart.js";
import { chatRouter } from "./routes/chat.js";
import { evalRouter } from "./routes/eval.js";
import { healthRouter } from "./routes/health.js";
import { mcpRouter } from "./routes/mcp.js";
import { ordersRouter } from "./routes/orders.js";
import { restaurantsRouter } from "./routes/restaurants.js";
import { GuardrailError } from "./services/guardrails.js";

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: process.env.CORS_ORIGIN || "http://localhost:5173",
      credentials: true,
    }),
  );
  app.use(express.json());

  app.use("/health", healthRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/profile", profileRouter);
  app.use("/api/eval", evalRouter);
  app.use("/api/restaurants", restaurantsRouter);
  app.use("/api/cart", cartRouter);
  app.use("/api/chat", chatRouter);
  app.use("/api/orders", ordersRouter);
  app.use("/mcp", mcpRouter);

  app.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
      if (err instanceof ZodError) {
        res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid request data",
            issues: err.issues,
          },
        });
        return;
      }

      if (
        err instanceof SyntaxError &&
        (err as { type?: string }).type === "entity.parse.failed"
      ) {
        res.status(400).json({
          error: {
            code: "INVALID_JSON",
            message: "Malformed JSON request body",
          },
        });
        return;
      }

      if (err instanceof GuardrailError) {
        res.status(err.statusCode).json({
          error: {
            code: err.code,
            message: err.message,
            ...(err.details ? { details: err.details } : {}),
          },
        });
        return;
      }

      console.error("Unhandled API error:", err);
      res.status(500).json({
        error: {
          code: "INTERNAL_ERROR",
          message: "Internal server error",
        },
      });
    },
  );

  return app;
}
