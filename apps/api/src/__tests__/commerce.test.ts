import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeCartHash, GuardrailError } from "../services/guardrails.js";

const mockTx = {
  orderConfirmation: {
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  cartItem: {
    findMany: vi.fn(),
    deleteMany: vi.fn(),
  },
  user: {
    findUniqueOrThrow: vi.fn(),
  },
  order: {
    create: vi.fn(),
  },
};

vi.mock("../lib/prisma.js", () => ({
  prisma: {
    $transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) =>
      cb(mockTx),
    ),
  },
}));

import { calculateEtaMinutes, placeOrder } from "../services/commerce.js";

describe("commerce service", () => {
  const user = {
    id: "user-1",
    city: "Bengaluru",
    diet: "veg" as const,
    allergens: [] as string[],
  };

  const openRestaurant = {
    id: "R001",
    name: "Test Kitchen",
    city: "Bengaluru",
    isOpen: true,
    lat: 12.99,
    lng: 77.61,
  };

  const vegDish = {
    id: "D0001",
    restaurantId: "R001",
    name: "Masala Dosa",
    vegType: "veg" as const,
    jainFriendly: false,
    allergens: [] as string[],
    price: 250,
    prepMinutes: 15,
    restaurant: openRestaurant,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("calculateEtaMinutes", () => {
    it("returns positive realistic minutes combining travel and prep time", () => {
      const eta = calculateEtaMinutes(
        { lat: 13.04221, lng: 77.61355, city: "Bengaluru" },
        12,
        "Bengaluru",
      );
      expect(eta).toBeGreaterThanOrEqual(20);
      expect(eta).toBeLessThan(90);
      expect(Number.isInteger(eta)).toBe(true);
    });
  });

  describe("placeOrder confirmation lock", () => {
    it("rejects missing or wrong-user confirmationId", async () => {
      mockTx.orderConfirmation.findFirst.mockResolvedValue(null);

      await expect(placeOrder(user, "missing-id")).rejects.toMatchObject({
        code: "CONFIRMATION_INVALID",
      });
      expect(mockTx.orderConfirmation.findFirst).toHaveBeenCalledWith({
        where: { id: "missing-id", userId: user.id },
      });
    });

    it("rejects already used confirmationId", async () => {
      mockTx.orderConfirmation.findFirst.mockResolvedValue({
        id: "conf-1",
        userId: user.id,
        cartHash: "abc",
        totalAmount: 250,
        requiresHighValueConfirm: false,
        expiresAt: new Date(Date.now() + 60_000),
        usedAt: new Date(),
      });

      await expect(placeOrder(user, "conf-1")).rejects.toMatchObject({
        code: "CONFIRMATION_USED",
      });
    });

    it("rejects expired confirmationId", async () => {
      mockTx.orderConfirmation.findFirst.mockResolvedValue({
        id: "conf-1",
        userId: user.id,
        cartHash: "abc",
        totalAmount: 250,
        requiresHighValueConfirm: false,
        expiresAt: new Date(Date.now() - 1000),
        usedAt: null,
      });

      await expect(placeOrder(user, "conf-1")).rejects.toMatchObject({
        code: "CONFIRMATION_EXPIRED",
      });
    });

    it("rejects when cart hash does not match confirmation", async () => {
      const originalHash = computeCartHash([
        { dishId: "D0001", quantity: 1, unitPrice: 250 },
      ]);

      mockTx.orderConfirmation.findFirst.mockResolvedValue({
        id: "conf-1",
        userId: user.id,
        cartHash: originalHash,
        totalAmount: 250,
        requiresHighValueConfirm: false,
        expiresAt: new Date(Date.now() + 60_000),
        usedAt: null,
      });

      mockTx.cartItem.findMany.mockResolvedValue([
        { dishId: "D0001", quantity: 2, dish: vegDish },
      ]);

      await expect(placeOrder(user, "conf-1")).rejects.toMatchObject({
        code: "CART_CHANGED",
      });
    });

    it("requires explicit highValueConfirmed when total exceeds ₹2,000", async () => {
      const expensiveDish = { ...vegDish, price: 2500 };
      const hash = computeCartHash([
        { dishId: "D0001", quantity: 1, unitPrice: 2500 },
      ]);

      mockTx.orderConfirmation.findFirst.mockResolvedValue({
        id: "conf-hv",
        userId: user.id,
        cartHash: hash,
        totalAmount: 2500,
        requiresHighValueConfirm: true,
        expiresAt: new Date(Date.now() + 60_000),
        usedAt: null,
      });
      mockTx.cartItem.findMany.mockResolvedValue([
        { dishId: "D0001", quantity: 1, dish: expensiveDish },
      ]);

      await expect(placeOrder(user, "conf-hv", false)).rejects.toBeInstanceOf(
        GuardrailError,
      );
      await expect(placeOrder(user, "conf-hv", false)).rejects.toMatchObject({
        code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
      });
    });

    it("places order using DB user.address, marks confirmation used, and clears cart", async () => {
      const hash = computeCartHash([
        { dishId: "D0001", quantity: 2, unitPrice: 250 },
      ]);

      mockTx.orderConfirmation.findFirst.mockResolvedValue({
        id: "conf-ok",
        userId: user.id,
        cartHash: hash,
        totalAmount: 500,
        requiresHighValueConfirm: false,
        expiresAt: new Date(Date.now() + 60_000),
        usedAt: null,
      });
      mockTx.cartItem.findMany.mockResolvedValue([
        { dishId: "D0001", quantity: 2, dish: vegDish },
      ]);
      mockTx.user.findUniqueOrThrow.mockResolvedValue({
        address: "42 Indiranagar, Bengaluru",
      });
      mockTx.order.create.mockResolvedValue({
        id: "order-1",
        deliveryAddress: "42 Indiranagar, Bengaluru",
        totalAmount: 500,
        status: "PLACED",
      });

      const order = await placeOrder(user, "conf-ok");

      expect(order.deliveryAddress).toBe("42 Indiranagar, Bengaluru");
      expect(mockTx.orderConfirmation.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "conf-ok" },
        }),
      );
      expect(mockTx.cartItem.deleteMany).toHaveBeenCalledWith({
        where: { userId: user.id },
      });
    });
  });
});
