import { createHash } from "node:crypto";
import {
  HIGH_VALUE_THRESHOLD_INR,
  type Diet,
  type VegType,
} from "@twiggy/shared";

export type GuardrailErrorCode =
  | "RESTAURANT_CLOSED"
  | "DIET_VIOLATION"
  | "ALLERGEN_VIOLATION"
  | "MULTI_RESTAURANT_CART"
  | "EMPTY_CART"
  | "CONFIRMATION_INVALID"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_USED"
  | "CART_CHANGED"
  | "HIGH_VALUE_CONFIRMATION_REQUIRED"
  | "NOT_FOUND"
  | "ORDER_NOT_CANCELLABLE"
  | "INVALID_QUANTITY";

export class GuardrailError extends Error {
  readonly code: GuardrailErrorCode;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(
    code: GuardrailErrorCode,
    message: string,
    statusCode = 400,
    details?: unknown,
  ) {
    super(message);
    this.name = "GuardrailError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function assertRestaurantOpen(restaurant: {
  isOpen: boolean;
  name?: string;
  id?: string;
}): void {
  if (!restaurant.isOpen) {
    const label = restaurant.name ?? restaurant.id ?? "This restaurant";
    throw new GuardrailError(
      "RESTAURANT_CLOSED",
      `${label} is currently closed and not accepting orders.`,
      400,
    );
  }
}

export function assertDietAllowed(
  userDiet: Diet,
  dish: { vegType: VegType; jainFriendly: boolean; name?: string },
): void {
  const dishLabel = dish.name ?? "This dish";

  switch (userDiet) {
    case "veg":
      if (dish.vegType !== "veg") {
        throw new GuardrailError(
          "DIET_VIOLATION",
          `${dishLabel} (${dish.vegType}) is not allowed for a veg diet.`,
          400,
        );
      }
      return;
    case "jain":
      if (dish.vegType !== "veg" || !dish.jainFriendly) {
        throw new GuardrailError(
          "DIET_VIOLATION",
          `${dishLabel} is not Jain-friendly and is not allowed for a jain diet.`,
          400,
        );
      }
      return;
    case "eggetarian":
      if (dish.vegType !== "veg" && dish.vegType !== "egg") {
        throw new GuardrailError(
          "DIET_VIOLATION",
          `${dishLabel} (${dish.vegType}) is not allowed for an eggetarian diet.`,
          400,
        );
      }
      return;
    case "nonveg":
      return;
  }
}

export function assertNoAllergen(
  userAllergens: readonly string[],
  dish: { allergens: readonly string[]; vegType: VegType; name?: string },
): void {
  if (userAllergens.length === 0) return;

  const userSet = new Set(userAllergens.map((a) => a.toLowerCase()));
  const dishLabel = dish.name ?? "This dish";

  if (userSet.has("egg") && dish.vegType === "egg") {
    throw new GuardrailError(
      "ALLERGEN_VIOLATION",
      `${dishLabel} is an egg dish and conflicts with your egg allergen.`,
      400,
    );
  }

  const conflicts = dish.allergens.filter((a) => userSet.has(a.toLowerCase()));
  if (conflicts.length > 0) {
    throw new GuardrailError(
      "ALLERGEN_VIOLATION",
      `${dishLabel} contains restricted allergen(s): ${conflicts.join(", ")}.`,
      400,
    );
  }
}

export function checkDishSafety(
  user: { diet: Diet; allergens: readonly string[] },
  dish: {
    vegType: VegType;
    jainFriendly: boolean;
    allergens: readonly string[];
    name?: string;
  },
): { safe: boolean; blockedReason?: string } {
  try {
    assertDietAllowed(user.diet, dish);
    assertNoAllergen(user.allergens, dish);
    return { safe: true };
  } catch (err) {
    if (err instanceof GuardrailError) {
      return { safe: false, blockedReason: err.message };
    }
    throw err;
  }
}

export function computeCartHash(
  items: ReadonlyArray<{
    dishId: string;
    quantity: number;
    unitPrice: number;
  }>,
): string {
  const canonical = [...items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((item) => `${item.dishId}:${item.quantity}:${item.unitPrice}`)
    .join("|");

  return createHash("sha256").update(canonical).digest("hex");
}

export function requiresHighValueConfirm(totalAmount: number): boolean {
  return totalAmount > HIGH_VALUE_THRESHOLD_INR;
}
