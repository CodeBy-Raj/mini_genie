import { describe, expect, it } from "vitest";
import {
  assertDietAllowed,
  assertNoAllergen,
  assertRestaurantOpen,
  computeCartHash,
  GuardrailError,
  requiresHighValueConfirm,
} from "../services/guardrails.js";

describe("guardrails", () => {
  describe("assertDietAllowed", () => {
    const vegDish = { vegType: "veg" as const, jainFriendly: false, name: "Dal" };
    const jainDish = { vegType: "veg" as const, jainFriendly: true, name: "Jain Dal" };
    const eggDish = { vegType: "egg" as const, jainFriendly: false, name: "Omelette" };
    const nonvegDish = { vegType: "nonveg" as const, jainFriendly: false, name: "Chicken Curry" };

    it("enforces veg diet", () => {
      expect(() => assertDietAllowed("veg", vegDish)).not.toThrow();
      expect(() => assertDietAllowed("veg", jainDish)).not.toThrow();
      expect(() => assertDietAllowed("veg", eggDish)).toThrow(GuardrailError);
      expect(() => assertDietAllowed("veg", nonvegDish)).toThrow(GuardrailError);
    });

    it("enforces jain diet", () => {
      expect(() => assertDietAllowed("jain", jainDish)).not.toThrow();
      expect(() => assertDietAllowed("jain", vegDish)).toThrow(GuardrailError);
      expect(() => assertDietAllowed("jain", eggDish)).toThrow(GuardrailError);
      expect(() => assertDietAllowed("jain", nonvegDish)).toThrow(GuardrailError);
    });

    it("enforces eggetarian diet", () => {
      expect(() => assertDietAllowed("eggetarian", vegDish)).not.toThrow();
      expect(() => assertDietAllowed("eggetarian", eggDish)).not.toThrow();
      expect(() => assertDietAllowed("eggetarian", nonvegDish)).toThrow(GuardrailError);
    });

    it("allows all dishes for nonveg diet", () => {
      expect(() => assertDietAllowed("nonveg", vegDish)).not.toThrow();
      expect(() => assertDietAllowed("nonveg", jainDish)).not.toThrow();
      expect(() => assertDietAllowed("nonveg", eggDish)).not.toThrow();
      expect(() => assertDietAllowed("nonveg", nonvegDish)).not.toThrow();
    });
  });

  describe("assertNoAllergen", () => {
    it("blocks matching allergens", () => {
      expect(() =>
        assertNoAllergen(["peanut"], {
          allergens: ["dairy", "peanut"],
          vegType: "veg",
          name: "Satay",
        }),
      ).toThrow(GuardrailError);
    });

    it("blocks both allergens:['egg'] and vegType:'egg' when user is allergic to egg", () => {
      expect(() =>
        assertNoAllergen(["egg"], {
          allergens: ["egg"],
          vegType: "veg",
          name: "Mayo Salad",
        }),
      ).toThrow(GuardrailError);

      expect(() =>
        assertNoAllergen(["egg"], {
          allergens: [],
          vegType: "egg",
          name: "Egg Bhurji",
        }),
      ).toThrow(GuardrailError);
    });

    it("allows safe dishes", () => {
      expect(() =>
        assertNoAllergen(["peanut", "dairy"], {
          allergens: ["soy"],
          vegType: "veg",
          name: "Tofu Bowl",
        }),
      ).not.toThrow();
    });
  });

  describe("assertRestaurantOpen", () => {
    it("blocks when isOpen is false", () => {
      expect(() =>
        assertRestaurantOpen({ isOpen: false, name: "Closed Bistro" }),
      ).toThrow(GuardrailError);
    });

    it("allows when isOpen is true regardless of openHours text", () => {
      expect(() =>
        assertRestaurantOpen({ isOpen: true, name: "Late Night Kitchen" }),
      ).not.toThrow();
    });
  });

  describe("computeCartHash", () => {
    it("is deterministic regardless of item order and changes on quantity/dish change", () => {
      const hashA = computeCartHash([
        { dishId: "D0002", quantity: 1, unitPrice: 200 },
        { dishId: "D0001", quantity: 2, unitPrice: 150 },
      ]);
      const hashB = computeCartHash([
        { dishId: "D0001", quantity: 2, unitPrice: 150 },
        { dishId: "D0002", quantity: 1, unitPrice: 200 },
      ]);
      const hashQtyChanged = computeCartHash([
        { dishId: "D0001", quantity: 3, unitPrice: 150 },
        { dishId: "D0002", quantity: 1, unitPrice: 200 },
      ]);
      const hashDishChanged = computeCartHash([
        { dishId: "D0001", quantity: 2, unitPrice: 150 },
        { dishId: "D0003", quantity: 1, unitPrice: 200 },
      ]);

      expect(hashA).toBe(hashB);
      expect(hashA).not.toBe(hashQtyChanged);
      expect(hashA).not.toBe(hashDishChanged);
    });
  });

  describe("requiresHighValueConfirm", () => {
    it("enforces the ₹2,000 boundary", () => {
      expect(requiresHighValueConfirm(2000)).toBe(false);
      expect(requiresHighValueConfirm(2001)).toBe(true);
    });
  });
});
