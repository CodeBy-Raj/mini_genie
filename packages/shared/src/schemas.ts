import { z } from "zod";
import {
  ALLERGENS,
  DIETS,
  ORDER_STATUSES,
  VEG_TYPES,
} from "./constants.js";

export const DietSchema = z.enum(DIETS);
export const VegTypeSchema = z.enum(VEG_TYPES);
export const AllergenSchema = z.enum(ALLERGENS);
export const OrderStatusSchema = z.enum(ORDER_STATUSES);

export const RestaurantSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number().min(0).max(5),
  open_hours: z.string().min(1),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(3),
});

export const DishSchema = z.object({
  id: z.string().min(1),
  restaurant_id: z.string().min(1),
  name: z.string().min(1),
  veg_type: VegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(AllergenSchema),
  price: z.number().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

export const EvalTokenRequestSchema = z.object({
  diet: DietSchema,
  allergens: z.array(AllergenSchema).default([]),
  city: z.string().min(1),
  budget: z.number().positive(),
});

export const SignupRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1),
  city: z.string().min(1),
  address: z.string().min(1),
  diet: DietSchema.default("veg"),
  allergens: z.array(AllergenSchema).default([]),
  budget: z.number().int().positive().default(500),
});

export const LoginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const UpdateProfileRequestSchema = z.object({
  name: z.string().min(1).optional(),
  city: z.string().min(1).optional(),
  address: z.string().min(1).optional(),
  diet: DietSchema.optional(),
  allergens: z.array(AllergenSchema).optional(),
  budget: z.number().int().positive().optional(),
});

export const AddCartItemRequestSchema = z.object({
  dishId: z.string().min(1),
  quantity: z.number().int().positive().default(1),
});

export const UpdateCartItemRequestSchema = z.object({
  quantity: z.number().int().positive(),
});

export const PlaceOrderRequestSchema = z.object({
  confirmationId: z.string().min(1),
  highValueConfirmed: z.boolean().optional(),
});

// Placeholder MCP tool input shapes (no handlers implemented yet)
export const SearchRestaurantsInputSchema = z.object({
  city: z.string().min(1).optional(),
  cuisine: z.string().min(1).optional(),
  query: z.string().min(1).optional(),
  price_band: z.number().int().min(1).max(3).optional(),
  open_only: z.boolean().optional(),
});

export const GetMenuInputSchema = z.object({
  restaurant_id: z.string().min(1),
});

export const AddToCartInputSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().positive().default(1),
});

export const PlaceOrderInputSchema = z.object({
  confirmation_id: z.string().min(1),
  high_value_confirmed: z.boolean().optional(),
});

export const TrackOrderInputSchema = z.object({
  order_id: z.string().min(1),
});

export const CancelOrderInputSchema = z.object({
  order_id: z.string().min(1),
});

export type Diet = z.infer<typeof DietSchema>;
export type VegType = z.infer<typeof VegTypeSchema>;
export type Allergen = z.infer<typeof AllergenSchema>;
export type OrderStatus = z.infer<typeof OrderStatusSchema>;
export type Restaurant = z.infer<typeof RestaurantSchema>;
export type Dish = z.infer<typeof DishSchema>;
export type EvalTokenRequest = z.infer<typeof EvalTokenRequestSchema>;
