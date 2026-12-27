import { useCallback, useEffect, useState } from "react";
import { ApiError, apiRequest, type OrderRecord } from "../lib/api";

const LIFECYCLE_STEPS = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

export function OrdersView() {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    try {
      const data = await apiRequest<{ orders: OrderRecord[] }>("/api/orders");
      setOrders(data.orders);
      setError(null);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load orders",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const hasActiveOrder = orders.some(
    (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED",
  );

  useEffect(() => {
    if (!hasActiveOrder) return;
    const timer = setInterval(() => {
      void loadOrders();
    }, 5000);
    return () => clearInterval(timer);
  }, [hasActiveOrder, loadOrders]);

  const handleCancel = async (orderId: string) => {
    setCancellingId(orderId);
    setError(null);
    try {
      await apiRequest(`/api/orders/${orderId}/cancel`, { method: "POST" });
      await loadOrders();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to cancel order",
      );
    } finally {
      setCancellingId(null);
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-400">
        Loading orders...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-stone-900">Your Orders</h2>
          <p className="text-xs text-stone-500">
            {hasActiveOrder
              ? "Auto-refreshing every 5 seconds for live status updates"
              : "Order history"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOrders()}
          className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
        >
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-400">
          You have not placed any orders yet.
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const isCancelled = order.status === "CANCELLED";
            const isDelivered = order.status === "DELIVERED";
            const activeIndex = LIFECYCLE_STEPS.indexOf(
              order.status as (typeof LIFECYCLE_STEPS)[number],
            );

            return (
              <div
                key={order.id}
                className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-semibold text-stone-900">
                        {order.restaurant.name}
                      </h3>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          isCancelled
                            ? "bg-red-100 text-red-700"
                            : isDelivered
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-orange-100 text-orange-800"
                        }`}
                      >
                        {order.status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-stone-500">
                      Delivering to: {order.deliveryAddress} • ETA{" "}
                      {order.etaMinutes} mins
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="text-base font-bold text-stone-900">
                        ₹{order.totalAmount}
                      </div>
                      <div className="font-mono text-[11px] text-stone-400">
                        {order.id.slice(0, 8)}
                      </div>
                    </div>
                    {!isCancelled && !isDelivered && (
                      <button
                        type="button"
                        disabled={cancellingId === order.id}
                        onClick={() => void handleCancel(order.id)}
                        className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        {cancellingId === order.id
                          ? "Cancelling..."
                          : "Cancel Order"}
                      </button>
                    )}
                  </div>
                </div>

                {!isCancelled && (
                  <div className="mt-4 grid grid-cols-5 gap-2">
                    {LIFECYCLE_STEPS.map((step, idx) => {
                      const reached = idx <= activeIndex;
                      return (
                        <div key={step} className="space-y-1">
                          <div
                            className={`h-1.5 rounded-full ${
                              reached ? "bg-orange-500" : "bg-stone-200"
                            }`}
                          />
                          <div
                            className={`text-[10px] font-medium ${
                              reached ? "text-stone-900" : "text-stone-400"
                            }`}
                          >
                            {step.replace(/_/g, " ")}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="mt-4 border-t border-stone-100 pt-3">
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
                    {order.items.map((item) => (
                      <span key={item.id}>
                        {item.dishName} × {item.quantity} (₹
                        {item.unitPrice * item.quantity})
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
