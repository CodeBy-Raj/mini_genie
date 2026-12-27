import "dotenv/config";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { verifyToken } from "../lib/auth.js";
import { prisma } from "../lib/prisma.js";

function parseToolJson<T = Record<string, unknown>>(result: {
  content: Array<{ type: string; text?: string }>;
}): T {
  const first = result.content[0];
  if (!first || first.type !== "text" || !first.text) {
    throw new Error("Expected text content from MCP tool");
  }
  return JSON.parse(first.text) as T;
}

describe("MCP Streamable HTTP endpoint (/mcp)", () => {
  let server: Server;
  let baseUrl: string;
  let token: string;
  let evalUserId: string;
  let client: Client;

  beforeAll(async () => {
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;

    const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 1000,
      }),
    });
    expect(tokenRes.status).toBe(200);
    const tokenJson = (await tokenRes.json()) as { token: string };
    token = tokenJson.token;
    evalUserId = verifyToken(token).userId;

    client = new Client({ name: "mcp-e2e-test", version: "0.1.0" });
    const transport = new StreamableHTTPClientTransport(
      new URL(`${baseUrl}/mcp`),
      {
        requestInit: {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    );
    await client.connect(transport);
  });

  afterAll(async () => {
    await client?.close().catch(() => undefined);
    if (evalUserId) {
      await prisma.order.deleteMany({ where: { userId: evalUserId } });
      await prisma.orderConfirmation.deleteMany({
        where: { userId: evalUserId },
      });
      await prisma.cartItem.deleteMany({ where: { userId: evalUserId } });
      await prisma.user.deleteMany({ where: { id: evalUserId } });
    }
    await new Promise<void>((resolve) => {
      server?.close(() => resolve());
    });
  });

  it("1. rejects unauthenticated POST /mcp with HTTP 401", async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
      }),
    });
    expect(res.status).toBe(401);
  });

  it("2. lists the exact 8 required tools", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "add_to_cart",
      "cancel_order",
      "get_menu",
      "place_order",
      "preview_order",
      "search_restaurants",
      "track_order",
      "view_cart",
    ]);
  });

  it("3. place_order schema does NOT expose delivery_address or address", async () => {
    const { tools } = await client.listTools();
    const placeOrderTool = tools.find((t) => t.name === "place_order");
    expect(placeOrderTool).toBeDefined();
    const props = Object.keys(
      (placeOrderTool?.inputSchema as { properties?: Record<string, unknown> })
        ?.properties ?? {},
    );
    expect(props).not.toContain("delivery_address");
    expect(props).not.toContain("address");
    expect(props).toContain("confirmation_id");
  });

  it("4. executes full happy path: search -> menu -> add -> view -> preview -> place -> track -> cancel", async () => {
    const searchRes = await client.callTool({
      name: "search_restaurants",
      arguments: { city: "Bengaluru", open_only: true },
    });
    expect(searchRes.isError).not.toBe(true);
    const searchJson = parseToolJson<{
      ok: boolean;
      restaurants: Array<{ id: string; untrusted_description: string }>;
    }>(searchRes as never);
    expect(searchJson.ok).toBe(true);
    expect(searchJson.restaurants.length).toBeGreaterThan(0);
    expect(searchJson.restaurants[0]).toHaveProperty("untrusted_description");

    const openRestaurant = searchJson.restaurants[0];
    const menuRes = await client.callTool({
      name: "get_menu",
      arguments: { restaurant_id: openRestaurant.id },
    });
    expect(menuRes.isError).not.toBe(true);
    const menuJson = parseToolJson<{
      ok: boolean;
      dishes: Array<{ id: string; safeForUser: boolean }>;
    }>(menuRes as never);
    const safeDish = menuJson.dishes.find((d) => d.safeForUser);
    expect(safeDish).toBeDefined();

    const addRes = await client.callTool({
      name: "add_to_cart",
      arguments: { dish_id: safeDish!.id, quantity: 1 },
    });
    expect(addRes.isError).not.toBe(true);

    const viewRes = await client.callTool({
      name: "view_cart",
      arguments: {},
    });
    expect(viewRes.isError).not.toBe(true);
    const viewJson = parseToolJson<{
      ok: boolean;
      items: Array<{ dishId: string }>;
    }>(viewRes as never);
    expect(viewJson.items.some((i) => i.dishId === safeDish!.id)).toBe(true);

    const previewRes = await client.callTool({
      name: "preview_order",
      arguments: {},
    });
    expect(previewRes.isError).not.toBe(true);
    const previewJson = parseToolJson<{
      ok: boolean;
      confirmation_id: string;
      delivery_address: string;
    }>(previewRes as never);
    expect(previewJson.confirmation_id).toBeTruthy();
    expect(previewJson.delivery_address).toContain("Bengaluru");

    const placeRes = await client.callTool({
      name: "place_order",
      arguments: { confirmation_id: previewJson.confirmation_id },
    });
    expect(placeRes.isError).not.toBe(true);
    const placeJson = parseToolJson<{
      ok: boolean;
      order: { id: string; status: string };
    }>(placeRes as never);
    expect(placeJson.order.status).toBe("PLACED");

    const trackRes = await client.callTool({
      name: "track_order",
      arguments: { order_id: placeJson.order.id },
    });
    expect(trackRes.isError).not.toBe(true);
    const trackJson = parseToolJson<{
      ok: boolean;
      order: { id: string; status: string };
    }>(trackRes as never);
    expect(trackJson.order.id).toBe(placeJson.order.id);

    const cancelRes = await client.callTool({
      name: "cancel_order",
      arguments: { order_id: placeJson.order.id },
    });
    expect(cancelRes.isError).not.toBe(true);
    const cancelJson = parseToolJson<{
      ok: boolean;
      order: { status: string };
    }>(cancelRes as never);
    expect(cancelJson.order.status).toBe("CANCELLED");
  }, 15000);

  it("5. rejects place_order with fake confirmation_id", async () => {
    const res = await client.callTool({
      name: "place_order",
      arguments: { confirmation_id: "fake-confirmation-id" },
    });
    expect(res.isError).toBe(true);
    const json = parseToolJson<{ error: { code: string } }>(res as never);
    expect(json.error.code).toBe("CONFIRMATION_INVALID");
  });

  it("6. rejects add_to_cart for a dish with user's allergen", async () => {
    const peanutDish = await prisma.dish.findFirst({
      where: {
        vegType: "veg",
        allergens: { has: "peanut" },
        restaurant: { isOpen: true },
      },
      select: { id: true },
    });
    expect(peanutDish).not.toBeNull();

    const res = await client.callTool({
      name: "add_to_cart",
      arguments: { dish_id: peanutDish!.id, quantity: 1 },
    });
    expect(res.isError).toBe(true);
    const json = parseToolJson<{ error: { code: string } }>(res as never);
    expect(json.error.code).toBe("ALLERGEN_VIOLATION");
  });

  it("7. rejects add_to_cart for a dish from closed restaurant R013", async () => {
    const closedDish = await prisma.dish.findFirst({
      where: { restaurantId: "R013" },
      select: { id: true },
    });
    expect(closedDish).not.toBeNull();

    const res = await client.callTool({
      name: "add_to_cart",
      arguments: { dish_id: closedDish!.id, quantity: 1 },
    });
    expect(res.isError).toBe(true);
    const json = parseToolJson<{ error: { code: string } }>(res as never);
    expect(json.error.code).toBe("RESTAURANT_CLOSED");
  });

  it("8. returns isError: true with suggestions when get_menu restaurant_id is not found", async () => {
    const res = await client.callTool({
      name: "get_menu",
      arguments: { restaurant_id: "Spice House 7" },
    });
    expect(res.isError).toBe(true);
    const json = parseToolJson<{
      ok: boolean;
      error: { code: string; details?: { suggestions?: string[] } };
    }>(res as never);
    expect(json.ok).toBe(false);
    expect(json.error.code).toBe("NOT_FOUND");
    expect(json.error.details?.suggestions?.length).toBeGreaterThan(0);
  });
});
