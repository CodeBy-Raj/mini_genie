import { Router } from "express";
import { z } from "zod";
import { AllergenSchema, VegTypeSchema } from "@twiggy/shared";
import { requireAuth } from "../lib/auth.js";
import { getMenu, searchRestaurants } from "../services/commerce.js";

export const restaurantsRouter = Router();

const booleanQuery = z
  .enum(["true", "false"])
  .transform((v) => v === "true")
  .optional();

const SearchQuerySchema = z.object({
  city: z.string().min(1).optional(),
  cuisine: z.string().min(1).optional(),
  search: z.string().min(1).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  maxPrice: z.coerce.number().positive().optional(),
  vegOnly: booleanQuery,
  jainOnly: booleanQuery,
  openOnly: booleanQuery,
});

const MenuQuerySchema = z.object({
  vegType: VegTypeSchema.optional(),
  jainOnly: booleanQuery,
  minSpice: z.coerce.number().int().min(0).max(5).optional(),
  maxSpice: z.coerce.number().int().min(0).max(5).optional(),
  maxPrice: z.coerce.number().positive().optional(),
  excludeAllergens: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((val) => {
      if (!val) return undefined;
      const list = Array.isArray(val) ? val : val.split(",");
      return list
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => AllergenSchema.parse(s));
    }),
});

restaurantsRouter.get("/", requireAuth, async (req, res, next) => {
  try {
    const filters = SearchQuerySchema.parse(req.query);
    const restaurants = await searchRestaurants(req.user!, filters);
    res.json({ restaurants });
  } catch (err) {
    next(err);
  }
});

restaurantsRouter.get("/:id/menu", requireAuth, async (req, res, next) => {
  try {
    const filters = MenuQuerySchema.parse(req.query);
    const result = await getMenu(req.user!, String(req.params.id), filters);
    res.json(result);
  } catch (err) {
    next(err);
  }
});
