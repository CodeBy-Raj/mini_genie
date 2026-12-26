import { Router } from "express";
import {
  AddCartItemRequestSchema,
  UpdateCartItemRequestSchema,
} from "@twiggy/shared";
import { requireAuth } from "../lib/auth.js";
import {
  addToCart,
  clearCart,
  removeCartItem,
  updateCartItemQuantity,
  viewCart,
} from "../services/commerce.js";

export const cartRouter = Router();

cartRouter.use(requireAuth);

cartRouter.get("/", async (req, res, next) => {
  try {
    const cart = await viewCart(req.user!);
    res.json(cart);
  } catch (err) {
    next(err);
  }
});

cartRouter.post("/items", async (req, res, next) => {
  try {
    const input = AddCartItemRequestSchema.parse(req.body);
    const item = await addToCart(req.user!, input.dishId, input.quantity);
    res.status(201).json({ item });
  } catch (err) {
    next(err);
  }
});

cartRouter.patch("/items/:dishId", async (req, res, next) => {
  try {
    const input = UpdateCartItemRequestSchema.parse(req.body);
    const item = await updateCartItemQuantity(
      req.user!,
      String(req.params.dishId),
      input.quantity,
    );
    res.json({ item });
  } catch (err) {
    next(err);
  }
});

cartRouter.delete("/items/:dishId", async (req, res, next) => {
  try {
    const result = await removeCartItem(req.user!, String(req.params.dishId));
    res.json(result);
  } catch (err) {
    next(err);
  }
});

cartRouter.delete("/", async (req, res, next) => {
  try {
    const result = await clearCart(req.user!);
    res.json(result);
  } catch (err) {
    next(err);
  }
});
