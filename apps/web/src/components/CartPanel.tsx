import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  apiRequest,
  type CartState,
  type OrderPreview,
} from "../lib/api";

export function CartPanel({
  refreshKey,
  onOrderPlaced,
}: {
  refreshKey: number;
  onOrderPlaced: () => void;
}) {
  const [cart, setCart] = useState<CartState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);

  const loadCart = useCallback(async () => {
    try {
      const data = await apiRequest<CartState>("/api/cart");
      setCart(data);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load cart");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCart();
  }, [loadCart, refreshKey]);

  const updateQty = async (dishId: string, nextQty: number) => {
    setBusy(true);
    setError(null);
    try {
      if (nextQty <= 0) {
        await apiRequest(`/api/cart/items/${dishId}`, { method: "DELETE" });
      } else {
        await apiRequest(`/api/cart/items/${dishId}`, {
          method: "PATCH",
          body: JSON.stringify({ quantity: nextQty }),
        });
      }
      await loadCart();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update cart");
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiRequest("/api/cart", { method: "DELETE" });
      await loadCart();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to clear cart");
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await apiRequest<OrderPreview>("/api/orders/preview", {
        method: "POST",
      });
      setPreview(data);
      setHighValueChecked(false);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to preview order",
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          confirmationId: preview.confirmationId,
          highValueConfirmed: preview.requiresHighValueConfirm
            ? highValueChecked
            : false,
        }),
      });
      setPreview(null);
      await loadCart();
      onOrderPlaced();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to place order");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-[calc(100vh-8.5rem)] flex-col rounded-2xl border border-stone-200 bg-white shadow-xs">
      <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-stone-900">Live Cart</h2>
          <p className="text-xs text-stone-500">
            {cart?.restaurant ? cart.restaurant.name : "No items added yet"}
          </p>
        </div>
        {cart && cart.items.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={handleClear}
            className="rounded-lg px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
          >
            Clear Cart
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {error && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-12 text-center text-xs text-stone-400">
            Loading cart...
          </div>
        ) : !cart || cart.items.length === 0 ? (
          <div className="py-12 text-center text-xs text-stone-400">
            Your cart is empty. Ask Genie to add dishes!
          </div>
        ) : (
          <div className="space-y-3">
            {cart.requiresHighValueConfirm && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                <strong>High-value order:</strong> Total exceeds ₹2,000.
                Explicit confirmation will be required before placing.
              </div>
            )}

            {cart.items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 p-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-stone-900">
                    {item.name}
                  </div>
                  <div className="mt-0.5 text-xs text-stone-500">
                    ₹{item.unitPrice} × {item.quantity} = ₹{item.lineTotal}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void updateQty(item.dishId, item.quantity - 1)}
                    className="h-7 w-7 rounded-lg border border-stone-300 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                  >
                    −
                  </button>
                  <span className="w-6 text-center text-xs font-semibold">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void updateQty(item.dishId, item.quantity + 1)}
                    className="h-7 w-7 rounded-lg border border-stone-300 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                  >
                    +
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {cart && cart.items.length > 0 && (
        <div className="space-y-3 border-t border-stone-200 p-4">
          <div className="space-y-1 text-xs text-stone-600">
            <div className="flex justify-between">
              <span>Estimated ETA</span>
              <span className="font-medium text-stone-900">
                {cart.etaMinutes} mins
              </span>
            </div>
            <div className="flex justify-between text-sm font-bold text-stone-900">
              <span>Total</span>
              <span>₹{cart.totalAmount}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handlePreview}
            className="w-full rounded-xl bg-orange-500 py-2.5 text-sm font-semibold text-white transition hover:bg-orange-600 disabled:opacity-50"
          >
            Preview Order
          </button>
        </div>
      )}

      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-stone-900">
              Confirm Your Order
            </h3>
            <p className="mt-1 text-xs text-stone-500">
              From {preview.restaurant.name} • ETA {preview.etaMinutes} mins
            </p>

            <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 p-3 text-xs">
              <div className="font-semibold text-stone-700">
                Delivery Address (Profile)
              </div>
              <div className="mt-0.5 text-stone-600">
                {preview.deliveryAddress}
              </div>
            </div>

            <div className="mt-4 max-h-48 space-y-2 overflow-y-auto">
              {preview.items.map((item) => (
                <div
                  key={item.dishId}
                  className="flex justify-between text-sm text-stone-800"
                >
                  <span>
                    {item.name} × {item.quantity}
                  </span>
                  <span className="font-medium">₹{item.lineTotal}</span>
                </div>
              ))}
            </div>

            <div className="mt-4 flex justify-between border-t border-stone-200 pt-3 text-base font-bold text-stone-900">
              <span>Total</span>
              <span>₹{preview.totalAmount}</span>
            </div>

            {preview.requiresHighValueConfirm && (
              <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                <input
                  type="checkbox"
                  checked={highValueChecked}
                  onChange={(e) => setHighValueChecked(e.target.checked)}
                  className="mt-0.5 accent-orange-500"
                />
                <span>
                  I confirm placing this high-value order exceeding ₹2,000.
                </span>
              </label>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setPreview(null)}
                className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  busy ||
                  (preview.requiresHighValueConfirm && !highValueChecked)
                }
                onClick={handlePlaceOrder}
                className="rounded-xl bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
              >
                {busy ? "Placing..." : "Place Order"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
