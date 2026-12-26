import { Router } from "express";
import { PlaceOrderRequestSchema } from "@twiggy/shared";
import { requireAuth } from "../lib/auth.js";
import {
  cancelOrder,
  listOrders,
  placeOrder,
  previewOrder,
  trackOrder,
} from "../services/commerce.js";

export const ordersRouter = Router();

ordersRouter.use(requireAuth);

ordersRouter.post("/preview", async (req, res, next) => {
  try {
    const preview = await previewOrder(req.user!);
    res.json(preview);
  } catch (err) {
    next(err);
  }
});

ordersRouter.post("/", async (req, res, next) => {
  try {
    const input = PlaceOrderRequestSchema.parse(req.body);
    const order = await placeOrder(
      req.user!,
      input.confirmationId,
      input.highValueConfirmed,
    );
    res.status(201).json({ order });
  } catch (err) {
    next(err);
  }
});

ordersRouter.get("/", async (req, res, next) => {
  try {
    const orders = await listOrders(req.user!);
    res.json({ orders });
  } catch (err) {
    next(err);
  }
});

ordersRouter.get("/:id", async (req, res, next) => {
  try {
    const order = await trackOrder(req.user!, String(req.params.id));
    res.json({ order });
  } catch (err) {
    next(err);
  }
});

ordersRouter.post("/:id/cancel", async (req, res, next) => {
  try {
    const order = await cancelOrder(req.user!, String(req.params.id));
    res.json({ order });
  } catch (err) {
    next(err);
  }
});
