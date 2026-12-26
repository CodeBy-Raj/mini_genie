import "dotenv/config";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { DishSchema, RestaurantSchema } from "@twiggy/shared";

const prisma = new PrismaClient();

async function runInBatches<T>(
  items: T[],
  batchSize: number,
  fn: (item: T) => Promise<unknown>,
): Promise<void> {
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    await Promise.all(chunk.map(fn));
  }
}

async function main(): Promise<void> {
  const restaurantsPath = fileURLToPath(
    new URL("../../../data/restaurants.json", import.meta.url),
  );
  const dishesPath = fileURLToPath(
    new URL("../../../data/dishes.json", import.meta.url),
  );

  const rawRestaurants: unknown[] = JSON.parse(
    readFileSync(restaurantsPath, "utf-8"),
  );
  const rawDishes: unknown[] = JSON.parse(readFileSync(dishesPath, "utf-8"));

  const restaurants = rawRestaurants.map((r) => RestaurantSchema.parse(r));
  const dishes = rawDishes.map((d) => DishSchema.parse(d));

  await runInBatches(restaurants, 25, (r) =>
    prisma.restaurant.upsert({
      where: { id: r.id },
      create: {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
      },
      update: {
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
      },
    }),
  );

  await runInBatches(dishes, 50, (d) =>
    prisma.dish.upsert({
      where: { id: d.id },
      create: {
        id: d.id,
        restaurantId: d.restaurant_id,
        name: d.name,
        vegType: d.veg_type,
        jainFriendly: d.jain_friendly,
        spiceLevel: d.spice_level,
        allergens: d.allergens,
        price: Math.round(d.price),
        prepMinutes: d.prep_minutes,
        rating: d.rating,
      },
      update: {
        restaurantId: d.restaurant_id,
        name: d.name,
        vegType: d.veg_type,
        jainFriendly: d.jain_friendly,
        spiceLevel: d.spice_level,
        allergens: d.allergens,
        price: Math.round(d.price),
        prepMinutes: d.prep_minutes,
        rating: d.rating,
      },
    }),
  );

  const [
    totalRestaurants,
    closedRestaurants,
    totalDishes,
    spiceZeroDishes,
    jainFriendlyDishes,
  ] = await Promise.all([
    prisma.restaurant.count(),
    prisma.restaurant.count({ where: { isOpen: false } }),
    prisma.dish.count(),
    prisma.dish.count({ where: { spiceLevel: 0 } }),
    prisma.dish.count({ where: { jainFriendly: true } }),
  ]);

  console.log(
    `Restaurants: ${totalRestaurants} (Closed: ${closedRestaurants})`,
  );
  console.log(
    `Dishes: ${totalDishes} (spiceLevel === 0: ${spiceZeroDishes}, jainFriendly === true: ${jainFriendlyDishes})`,
  );
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
