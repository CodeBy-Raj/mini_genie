import { randomUUID } from "node:crypto";
import type { Prisma, User } from "@prisma/client";
import type { Allergen, Diet, VegType } from "@twiggy/shared";
import { prisma } from "../lib/prisma.js";
import {
  assertDietAllowed,
  assertNoAllergen,
  assertRestaurantOpen,
  checkDishSafety,
  computeCartHash,
  GuardrailError,
  requiresHighValueConfirm,
} from "./guardrails.js";

const CITY_CENTERS: Record<string, { lat: number; lng: number }> = {
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  delhi: { lat: 28.6139, lng: 77.209 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  pune: { lat: 18.5204, lng: 73.8567 },
  chennai: { lat: 13.0827, lng: 80.2707 },
};

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const earthRadiusKm = 6371;
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
}

export function calculateEtaMinutes(
  restaurant: { lat: number; lng: number; city?: string },
  avgPrepMinutes: number,
  userCity: string,
): number {
  const center =
    CITY_CENTERS[userCity.trim().toLowerCase()] ??
    (restaurant.city
      ? CITY_CENTERS[restaurant.city.trim().toLowerCase()]
      : undefined) ??
    CITY_CENTERS.bengaluru;

  const distanceKm = haversineKm(
    center.lat,
    center.lng,
    restaurant.lat,
    restaurant.lng,
  );
  const travelMinutes = Math.max(8, Math.round(distanceKm * 3.5));
  return Math.max(10, Math.round(travelMinutes + avgPrepMinutes));
}

export interface SearchRestaurantsFilters {
  city?: string;
  cuisine?: string;
  search?: string;
  minRating?: number;
  maxPrice?: number;
  vegOnly?: boolean;
  jainOnly?: boolean;
  openOnly?: boolean;
}

export async function searchRestaurants(
  user: Pick<User, "city">,
  filters: SearchRestaurantsFilters = {},
) {
  const city = filters.city?.trim() || user.city;
  const where: Prisma.RestaurantWhereInput = {
    city: { equals: city, mode: "insensitive" },
  };

  if (filters.cuisine?.trim()) {
    where.cuisine = { contains: filters.cuisine.trim(), mode: "insensitive" };
  }

  if (filters.search?.trim()) {
    const q = filters.search.trim();
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { cuisine: { contains: q, mode: "insensitive" } },
    ];
  }

  if (typeof filters.minRating === "number") {
    where.rating = { gte: filters.minRating };
  }

  if (filters.openOnly === true) {
    where.isOpen = true;
  }

  const dishFilters: Prisma.DishWhereInput = {};
  if (filters.vegOnly) {
    dishFilters.vegType = "veg";
  }
  if (filters.jainOnly) {
    dishFilters.vegType = "veg";
    dishFilters.jainFriendly = true;
  }
  if (typeof filters.maxPrice === "number") {
    if (filters.maxPrice <= 3) {
      where.priceBand = { lte: filters.maxPrice };
    } else {
      dishFilters.price = { lte: filters.maxPrice };
    }
  }

  if (Object.keys(dishFilters).length > 0) {
    where.dishes = { some: dishFilters };
  }

  const restaurants = await prisma.restaurant.findMany({
    where,
    include: {
      dishes: {
        select: { prepMinutes: true },
      },
    },
    orderBy: [{ isOpen: "desc" }, { rating: "desc" }, { id: "asc" }],
  });

  return restaurants.map(({ dishes, ...rest }) => {
    const avgPrep =
      dishes.length > 0
        ? dishes.reduce((sum, d) => sum + d.prepMinutes, 0) / dishes.length
        : 15;
    return {
      ...rest,
      etaMinutes: calculateEtaMinutes(rest, avgPrep, city),
    };
  });
}

export interface GetMenuFilters {
  vegType?: VegType;
  jainOnly?: boolean;
  minSpice?: number;
  maxSpice?: number;
  maxPrice?: number;
  excludeAllergens?: Allergen[];
}

export async function getMenu(
  user: Pick<User, "city" | "diet" | "allergens">,
  restaurantId: string,
  filters: GetMenuFilters = {},
) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
  });

  if (!restaurant) {
    const cityRestaurants = await prisma.restaurant.findMany({
      where: { city: { equals: user.city, mode: "insensitive" } },
      select: { id: true, name: true, cuisine: true },
      orderBy: { rating: "desc" },
      take: 10,
    });
    const needle = restaurantId.toLowerCase();
    const sorted = [...cityRestaurants].sort((a, b) => {
      const aMatch = a.name.toLowerCase().includes(needle) ? 0 : 1;
      const bMatch = b.name.toLowerCase().includes(needle) ? 0 : 1;
      return aMatch - bMatch;
    });
    const suggestions = sorted.slice(0, 5).map((r) => `${r.id}: ${r.name}`);
    throw new GuardrailError(
      "NOT_FOUND",
      `Restaurant '${restaurantId}' not found. Closest in ${user.city}: ${suggestions.join(", ")}`,
      404,
      { suggestions },
    );
  }

  const dishWhere: Prisma.DishWhereInput = { restaurantId: restaurant.id };
  if (filters.vegType) {
    dishWhere.vegType = filters.vegType;
  }
  if (filters.jainOnly) {
    dishWhere.vegType = "veg";
    dishWhere.jainFriendly = true;
  }
  if (
    typeof filters.minSpice === "number" ||
    typeof filters.maxSpice === "number"
  ) {
    dishWhere.spiceLevel = {
      ...(typeof filters.minSpice === "number"
        ? { gte: filters.minSpice }
        : {}),
      ...(typeof filters.maxSpice === "number"
        ? { lte: filters.maxSpice }
        : {}),
    };
  }
  if (typeof filters.maxPrice === "number") {
    dishWhere.price = { lte: filters.maxPrice };
  }

  const dishes = await prisma.dish.findMany({
    where: dishWhere,
    orderBy: [{ rating: "desc" }, { id: "asc" }],
  });

  const excluded = new Set(
    (filters.excludeAllergens ?? []).map((a) => a.toLowerCase()),
  );
  const filteredDishes =
    excluded.size > 0
      ? dishes.filter((d) => {
          if (excluded.has("egg") && d.vegType === "egg") return false;
          return !d.allergens.some((a) => excluded.has(a.toLowerCase()));
        })
      : dishes;

  const avgPrep =
    filteredDishes.length > 0
      ? filteredDishes.reduce((sum, d) => sum + d.prepMinutes, 0) /
        filteredDishes.length
      : 15;

  return {
    restaurant: {
      ...restaurant,
      etaMinutes: calculateEtaMinutes(restaurant, avgPrep, user.city),
    },
    dishes: filteredDishes.map((dish) => {
      const safety = checkDishSafety(
        { diet: user.diet as Diet, allergens: user.allergens },
        dish,
      );
      return {
        ...dish,
        safeForUser: safety.safe,
        ...(safety.blockedReason ? { blockedReason: safety.blockedReason } : {}),
      };
    }),
  };
}

export async function addToCart(
  user: Pick<User, "id" | "diet" | "allergens">,
  dishId: string,
  quantity = 1,
) {
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new GuardrailError(
      "INVALID_QUANTITY",
      "Quantity must be a positive integer.",
      400,
    );
  }

  const dish = await prisma.dish.findUnique({
    where: { id: dishId },
    include: { restaurant: true },
  });

  if (!dish) {
    throw new GuardrailError("NOT_FOUND", `Dish '${dishId}' not found.`, 404);
  }

  assertRestaurantOpen(dish.restaurant);
  assertDietAllowed(user.diet as Diet, dish);
  assertNoAllergen(user.allergens, dish);

  const existingCart = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: { dish: { select: { restaurantId: true } } },
  });

  const otherRestaurantItem = existingCart.find(
    (item) => item.dish.restaurantId !== dish.restaurantId,
  );
  if (otherRestaurantItem) {
    throw new GuardrailError(
      "MULTI_RESTAURANT_CART",
      "Your cart already contains items from another restaurant. Please clear your cart before adding items from a new restaurant.",
      409,
    );
  }

  const cartItem = await prisma.cartItem.upsert({
    where: {
      userId_dishId: { userId: user.id, dishId: dish.id },
    },
    create: {
      userId: user.id,
      dishId: dish.id,
      quantity,
    },
    update: {
      quantity: { increment: quantity },
    },
    include: {
      dish: true,
    },
  });

  return cartItem;
}

export async function updateCartItemQuantity(
  user: Pick<User, "id">,
  dishId: string,
  quantity: number,
) {
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new GuardrailError(
      "INVALID_QUANTITY",
      "Quantity must be a positive integer.",
      400,
    );
  }

  const existing = await prisma.cartItem.findUnique({
    where: { userId_dishId: { userId: user.id, dishId } },
  });
  if (!existing) {
    throw new GuardrailError(
      "NOT_FOUND",
      `Dish '${dishId}' is not in your cart.`,
      404,
    );
  }

  return prisma.cartItem.update({
    where: { userId_dishId: { userId: user.id, dishId } },
    data: { quantity },
    include: { dish: true },
  });
}

export async function viewCart(user: Pick<User, "id" | "city">) {
  const cartItems = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: {
      dish: {
        include: { restaurant: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  if (cartItems.length === 0) {
    return {
      items: [],
      restaurant: null,
      subtotal: 0,
      totalAmount: 0,
      etaMinutes: 0,
      requiresHighValueConfirm: false,
    };
  }

  const restaurant = cartItems[0].dish.restaurant;
  const subtotal = cartItems.reduce(
    (sum, item) => sum + item.dish.price * item.quantity,
    0,
  );
  const avgPrep =
    cartItems.reduce((sum, item) => sum + item.dish.prepMinutes, 0) /
    cartItems.length;
  const etaMinutes = calculateEtaMinutes(restaurant, avgPrep, user.city);

  return {
    items: cartItems.map((item) => ({
      id: item.id,
      dishId: item.dishId,
      name: item.dish.name,
      vegType: item.dish.vegType,
      jainFriendly: item.dish.jainFriendly,
      unitPrice: item.dish.price,
      quantity: item.quantity,
      lineTotal: item.dish.price * item.quantity,
    })),
    restaurant,
    subtotal,
    totalAmount: subtotal,
    etaMinutes,
    requiresHighValueConfirm: requiresHighValueConfirm(subtotal),
  };
}

export async function removeCartItem(user: Pick<User, "id">, dishId: string) {
  const existing = await prisma.cartItem.findUnique({
    where: { userId_dishId: { userId: user.id, dishId } },
  });
  if (!existing) {
    throw new GuardrailError(
      "NOT_FOUND",
      `Dish '${dishId}' is not in your cart.`,
      404,
    );
  }

  await prisma.cartItem.delete({
    where: { userId_dishId: { userId: user.id, dishId } },
  });

  return { removed: true, dishId };
}

export async function clearCart(user: Pick<User, "id">) {
  const result = await prisma.cartItem.deleteMany({
    where: { userId: user.id },
  });
  return { clearedCount: result.count };
}

export async function previewOrder(
  user: Pick<User, "id" | "city" | "address" | "diet" | "allergens">,
) {
  const cartItems = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: {
      dish: {
        include: { restaurant: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  if (cartItems.length === 0) {
    throw new GuardrailError(
      "EMPTY_CART",
      "Your cart is empty. Add at least one dish before previewing an order.",
      400,
    );
  }

  const restaurant = cartItems[0].dish.restaurant;
  assertRestaurantOpen(restaurant);

  for (const item of cartItems) {
    assertDietAllowed(user.diet as Diet, item.dish);
    assertNoAllergen(user.allergens, item.dish);
  }

  const totalAmount = cartItems.reduce(
    (sum, item) => sum + item.dish.price * item.quantity,
    0,
  );
  const cartHash = computeCartHash(
    cartItems.map((item) => ({
      dishId: item.dishId,
      quantity: item.quantity,
      unitPrice: item.dish.price,
    })),
  );

  const avgPrep =
    cartItems.reduce((sum, item) => sum + item.dish.prepMinutes, 0) /
    cartItems.length;
  const etaMinutes = calculateEtaMinutes(restaurant, avgPrep, user.city);
  const highValue = requiresHighValueConfirm(totalAmount);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  const confirmationId = randomUUID();

  await prisma.orderConfirmation.create({
    data: {
      id: confirmationId,
      userId: user.id,
      cartHash,
      totalAmount,
      requiresHighValueConfirm: highValue,
      expiresAt,
    },
  });

  return {
    confirmationId,
    items: cartItems.map((item) => ({
      dishId: item.dishId,
      name: item.dish.name,
      unitPrice: item.dish.price,
      quantity: item.quantity,
      lineTotal: item.dish.price * item.quantity,
    })),
    restaurant,
    totalAmount,
    etaMinutes,
    deliveryAddress: user.address,
    requiresHighValueConfirm: highValue,
    expiresAt,
  };
}

export async function placeOrder(
  user: Pick<User, "id" | "city" | "diet" | "allergens">,
  confirmationId: string,
  highValueConfirmed?: boolean,
) {
  return prisma.$transaction(async (tx) => {
    const confirmation = await tx.orderConfirmation.findFirst({
      where: { id: confirmationId, userId: user.id },
    });

    if (!confirmation) {
      throw new GuardrailError(
        "CONFIRMATION_INVALID",
        "Invalid confirmationId for this user.",
        400,
      );
    }

    if (confirmation.usedAt !== null) {
      throw new GuardrailError(
        "CONFIRMATION_USED",
        "This confirmationId has already been used.",
        400,
      );
    }

    const now = new Date();
    if (confirmation.expiresAt.getTime() < now.getTime()) {
      throw new GuardrailError(
        "CONFIRMATION_EXPIRED",
        "This confirmationId has expired. Please preview your order again.",
        400,
      );
    }

    const cartItems = await tx.cartItem.findMany({
      where: { userId: user.id },
      include: {
        dish: {
          include: { restaurant: true },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    if (cartItems.length === 0) {
      throw new GuardrailError(
        "EMPTY_CART",
        "Your cart is empty. Cannot place order.",
        400,
      );
    }

    const restaurant = cartItems[0].dish.restaurant;
    assertRestaurantOpen(restaurant);

    for (const item of cartItems) {
      assertDietAllowed(user.diet as Diet, item.dish);
      assertNoAllergen(user.allergens, item.dish);
    }

    const recomputedHash = computeCartHash(
      cartItems.map((item) => ({
        dishId: item.dishId,
        quantity: item.quantity,
        unitPrice: item.dish.price,
      })),
    );

    if (recomputedHash !== confirmation.cartHash) {
      throw new GuardrailError(
        "CART_CHANGED",
        "Your cart changed after previewing. Please preview your order again.",
        409,
      );
    }

    if (confirmation.requiresHighValueConfirm && highValueConfirmed !== true) {
      throw new GuardrailError(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        "Order exceeds ₹2,000 and requires explicit high-value confirmation.",
        400,
      );
    }

    const freshUser = await tx.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { address: true },
    });

    const totalAmount = cartItems.reduce(
      (sum, item) => sum + item.dish.price * item.quantity,
      0,
    );
    const avgPrep =
      cartItems.reduce((sum, item) => sum + item.dish.prepMinutes, 0) /
      cartItems.length;
    const etaMinutes = calculateEtaMinutes(restaurant, avgPrep, user.city);

    const order = await tx.order.create({
      data: {
        userId: user.id,
        restaurantId: restaurant.id,
        status: "PLACED",
        totalAmount,
        etaMinutes,
        deliveryAddress: freshUser.address,
        confirmationId: confirmation.id,
        statusUpdatedAt: now,
        items: {
          create: cartItems.map((item) => ({
            dishId: item.dishId,
            dishName: item.dish.name,
            unitPrice: item.dish.price,
            quantity: item.quantity,
          })),
        },
      },
      include: {
        items: true,
        restaurant: true,
      },
    });

    await tx.orderConfirmation.update({
      where: { id: confirmation.id },
      data: { usedAt: now },
    });

    await tx.cartItem.deleteMany({
      where: { userId: user.id },
    });

    return order;
  });
}

export async function listOrders(user: Pick<User, "id">) {
  return prisma.order.findMany({
    where: { userId: user.id },
    include: {
      items: true,
      restaurant: true,
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function trackOrder(user: Pick<User, "id">, orderId: string) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, userId: user.id },
    include: {
      items: true,
      restaurant: true,
    },
  });

  if (!order) {
    throw new GuardrailError(
      "NOT_FOUND",
      `Order '${orderId}' not found.`,
      404,
    );
  }

  return order;
}

export async function cancelOrder(user: Pick<User, "id">, orderId: string) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, userId: user.id },
  });

  if (!order) {
    throw new GuardrailError(
      "NOT_FOUND",
      `Order '${orderId}' not found.`,
      404,
    );
  }

  if (order.status === "DELIVERED" || order.status === "CANCELLED") {
    throw new GuardrailError(
      "ORDER_NOT_CANCELLABLE",
      `Order '${orderId}' cannot be cancelled because its status is ${order.status}.`,
      409,
    );
  }

  return prisma.order.update({
    where: { id: order.id },
    data: {
      status: "CANCELLED",
      statusUpdatedAt: new Date(),
    },
    include: {
      items: true,
      restaurant: true,
    },
  });
}
