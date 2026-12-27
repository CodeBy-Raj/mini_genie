import type { Allergen, Diet, OrderStatus, VegType } from "@twiggy/shared";

export const API_URL =
  import.meta.env.VITE_API_URL || "http://localhost:4000";

const TOKEN_STORAGE_KEY = "twiggy_genie_token";

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string): void {
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function clearStoredToken(): void {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  diet: Diet;
  allergens: Allergen[];
  budget: number;
  isEvalUser: boolean;
  createdAt: string;
}

export interface RestaurantInfo {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
}

export interface CartItem {
  id: string;
  dishId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface CartState {
  items: CartItem[];
  restaurant: RestaurantInfo | null;
  subtotal: number;
  totalAmount: number;
  etaMinutes: number;
  requiresHighValueConfirm: boolean;
}

export interface OrderPreview {
  confirmationId: string;
  items: Array<{
    dishId: string;
    name: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }>;
  restaurant: RestaurantInfo;
  totalAmount: number;
  etaMinutes: number;
  deliveryAddress: string;
  requiresHighValueConfirm: boolean;
  expiresAt: string;
}

export interface OrderRecord {
  id: string;
  restaurantId: string;
  status: OrderStatus;
  totalAmount: number;
  etaMinutes: number;
  deliveryAddress: string;
  statusUpdatedAt: string;
  createdAt: string;
  restaurant: RestaurantInfo;
  items: Array<{
    id: string;
    dishId: string;
    dishName: string;
    unitPrice: number;
    quantity: number;
  }>;
}

export interface ToolTraceItem {
  toolCallId: string;
  toolName: string;
  args: unknown;
  result?: unknown;
  isError?: boolean;
  status: "running" | "ok" | "blocked";
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolTraces?: ToolTraceItem[];
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });

  const text = await res.text();
  const json = text ? (JSON.parse(text) as Record<string, unknown>) : {};

  if (!res.ok) {
    const errObj = json.error as
      | { code?: string; message?: string }
      | undefined;
    throw new ApiError(
      errObj?.code ?? "REQUEST_FAILED",
      errObj?.message ?? `Request failed with status ${res.status}`,
      res.status,
    );
  }

  return json as T;
}

export interface ChatStreamHandlers {
  onText: (delta: string) => void;
  onToolCall: (payload: {
    toolCallId: string;
    toolName: string;
    args: unknown;
  }) => void;
  onToolResult: (payload: {
    toolCallId: string;
    toolName: string;
    result: unknown;
    isError: boolean;
  }) => void;
  onCartUpdated: () => void;
  onError: (message: string) => void;
  onDone: () => void;
}

export async function streamGenieChat(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  handlers: ChatStreamHandlers,
): Promise<void> {
  const token = getStoredToken();
  const res = await fetch(`${API_URL}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ messages }),
  });

  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    let message = `Chat request failed (${res.status})`;
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } };
      if (parsed.error?.message) message = parsed.error.message;
    } catch {
      // ignore parse failure
    }
    throw new Error(message);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processFrame = (frame: string) => {
    const lines = frame.split(/\r?\n/);
    let eventName = "message";
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice("event:".length).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice("data:".length).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join("\n");
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      return;
    }

    switch (eventName) {
      case "text":
        if (typeof data.delta === "string") handlers.onText(data.delta);
        break;
      case "tool_call":
        handlers.onToolCall({
          toolCallId: String(data.toolCallId ?? ""),
          toolName: String(data.toolName ?? ""),
          args: data.args,
        });
        break;
      case "tool_result":
        handlers.onToolResult({
          toolCallId: String(data.toolCallId ?? ""),
          toolName: String(data.toolName ?? ""),
          result: data.result,
          isError: Boolean(data.isError),
        });
        break;
      case "cart_updated":
        handlers.onCartUpdated();
        break;
      case "error":
        handlers.onError(String(data.message ?? "Streaming error"));
        break;
      case "done":
        handlers.onDone();
        break;
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIndex = buffer.indexOf("\n\n");
    while (sepIndex !== -1) {
      const frame = buffer.slice(0, sepIndex);
      buffer = buffer.slice(sepIndex + 2);
      if (frame.trim()) processFrame(frame);
      sepIndex = buffer.indexOf("\n\n");
    }
  }

  if (buffer.trim()) {
    processFrame(buffer);
  }
}
