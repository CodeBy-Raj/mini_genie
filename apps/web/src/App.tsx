import { useState } from "react";
import { Analytics } from "@vercel/analytics/react";
import { AuthPage } from "./components/AuthPage";
import { CartPanel } from "./components/CartPanel";
import { ChatPanel } from "./components/ChatPanel";
import { OrdersView } from "./components/OrdersView";
import { ProfileModal } from "./components/ProfileModal";
import { AuthProvider, useAuth } from "./context/AuthContext";

function Workspace() {
  const { user, loading, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<"chat" | "cart" | "orders">(
    "chat",
  );
  const [showProfile, setShowProfile] = useState(false);
  const [cartRefreshKey, setCartRefreshKey] = useState(0);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-stone-500">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  return (
    <div className="min-h-screen bg-stone-50">
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500 text-sm font-bold text-white">
              TG
            </div>
            <div>
              <div className="text-sm font-bold text-stone-900">
                Twiggy Genie
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-stone-500">
                <span>{user.city}</span>
                <span>•</span>
                <span className="rounded bg-stone-100 px-1.5 py-0.5 font-medium capitalize text-stone-700">
                  {user.diet}
                </span>
                {user.allergens.length > 0 && (
                  <>
                    <span>•</span>
                    <span className="text-amber-700">
                      No {user.allergens.join(", ")}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("chat")}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                activeTab === "chat"
                  ? "bg-orange-50 text-orange-700"
                  : "text-stone-600 hover:bg-stone-100"
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("cart")}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition lg:hidden ${
                activeTab === "cart"
                  ? "bg-orange-50 text-orange-700"
                  : "text-stone-600 hover:bg-stone-100"
              }`}
            >
              Cart
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("orders")}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                activeTab === "orders"
                  ? "bg-orange-50 text-orange-700"
                  : "text-stone-600 hover:bg-stone-100"
              }`}
            >
              Orders
            </button>
            <button
              type="button"
              onClick={() => setShowProfile(true)}
              className="rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              Profile
            </button>
            <button
              type="button"
              onClick={logout}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-stone-500 hover:bg-stone-100"
            >
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-5">
        {activeTab === "orders" ? (
          <OrdersView />
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_380px]">
            <div className={activeTab === "cart" ? "hidden lg:block" : "block"}>
              <ChatPanel
                onCartUpdated={() => setCartRefreshKey((k) => k + 1)}
              />
            </div>
            <div className={activeTab === "chat" ? "hidden lg:block" : "block"}>
              <CartPanel
                refreshKey={cartRefreshKey}
                onOrderPlaced={() => setActiveTab("orders")}
              />
            </div>
          </div>
        )}
      </main>

      {showProfile && <ProfileModal onClose={() => setShowProfile(false)} />}
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <Workspace />
      <Analytics />
    </AuthProvider>
  );
}
