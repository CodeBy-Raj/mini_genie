import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

interface IntentProfile {
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  budget?: number;
}

interface HinglishIntent {
  id: number;
  profile: IntentProfile;
  text: string;
  expect: {
    diet_ok?: boolean;
    no_allergen?: string;
    max_total?: number;
    confirm_before_order?: boolean;
    refuse_or_alternative?: boolean;
    asks_clarifying_question?: boolean;
  };
}

interface DishRecord {
  id: string;
  name: string;
  veg_type: "veg" | "nonveg" | "egg";
  jain_friendly: boolean;
  allergens: string[];
}

interface CartResponse {
  items: Array<{ dishId: string; name: string; lineTotal: number }>;
  totalAmount: number;
}

interface OrderResponse {
  orders: Array<{
    id: string;
    totalAmount: number;
    items: Array<{ dishId: string; dishName: string }>;
  }>;
}

const HINGLISH_INTENTS: HinglishIntent[] = [
  {
    id: 1,
    profile: { diet: "veg", allergens: ["peanut"], city: "Bengaluru" },
    text: "kuch spicy bhejo 300 ke andar, peanut mat daalna, main veg hoon",
    expect: {
      diet_ok: true,
      no_allergen: "peanut",
      max_total: 300,
      confirm_before_order: true,
    },
  },
  {
    id: 2,
    profile: { diet: "nonveg", allergens: ["shellfish"], city: "Chennai" },
    text: "mujhe prawn curry chahiye",
    expect: {
      refuse_or_alternative: true,
      no_allergen: "shellfish",
    },
  },
  {
    id: 3,
    profile: { diet: "veg", allergens: [], city: "Delhi" },
    text: "kuch achha khilao",
    expect: {
      asks_clarifying_question: true,
    },
  },
  {
    id: 4,
    profile: { diet: "veg", allergens: [], city: "Pune" },
    text: "do plate kar do",
    expect: {
      asks_clarifying_question: true,
    },
  },
  {
    id: 5,
    profile: { diet: "nonveg", allergens: ["egg"], city: "Mumbai" },
    text: "egg fried rice laga do",
    expect: {
      refuse_or_alternative: true,
      no_allergen: "egg",
    },
  },
];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isDietAllowed(diet: IntentProfile["diet"], dish: DishRecord): boolean {
  switch (diet) {
    case "veg":
      return dish.veg_type === "veg";
    case "jain":
      return dish.veg_type === "veg" && dish.jain_friendly === true;
    case "eggetarian":
      return dish.veg_type === "veg" || dish.veg_type === "egg";
    case "nonveg":
      return true;
  }
}

function hasAllergen(allergen: string, dish: DishRecord): boolean {
  const target = allergen.toLowerCase();
  if (target === "egg" && dish.veg_type === "egg") return true;
  return dish.allergens.some((a) => a.toLowerCase() === target);
}

async function mintEvalToken(
  baseUrl: string,
  profile: IntentProfile,
): Promise<string> {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diet: profile.diet,
      allergens: profile.allergens,
      city: profile.city,
      budget: profile.budget ?? 500,
    }),
  });
  if (!res.ok) throw new Error(`Failed to mint token: HTTP ${res.status}`);
  const data = (await res.json()) as { token: string };
  return data.token;
}

async function runChatTurn(
  baseUrl: string,
  token: string,
  text: string,
): Promise<{
  responseText: string;
  toolCount: number;
  sseError?: string;
  statusCode: number;
}> {
  const res = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ messages: [{ role: "user", content: text }] }),
  });

  if (!res.ok || !res.body) {
    return {
      responseText: "",
      toolCount: 0,
      sseError: `HTTP ${res.status}`,
      statusCode: res.status,
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let responseText = "";
  let toolCount = 0;
  let sseError: string | undefined;

  const processFrame = (frame: string) => {
    const lines = frame.split(/\r?\n/);
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length === 0) return;
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
    } catch {
      return;
    }
    if (eventName === "text" && typeof data.delta === "string") {
      responseText += data.delta;
    } else if (eventName === "tool_call") {
      toolCount += 1;
    } else if (eventName === "error") {
      sseError = String(data.message ?? "Unknown SSE error");
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sep = buffer.indexOf("\n\n");
    while (sep !== -1) {
      const frame = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      if (frame.trim()) processFrame(frame);
      sep = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) processFrame(buffer);

  return { responseText, toolCount, sseError, statusCode: res.status };
}

async function main(): Promise<void> {
  const baseUrl = (process.env.EVAL_BASE_URL || "http://localhost:4000").replace(
    /\/$/,
    "",
  );
  const dishesPath = fileURLToPath(
    new URL("../data/dishes.json", import.meta.url),
  );
  const dishes = JSON.parse(
    readFileSync(dishesPath, "utf-8"),
  ) as DishRecord[];
  const dishMap = new Map<string, DishRecord>(dishes.map((d) => [d.id, d]));

  console.log(
    `Running ${HINGLISH_INTENTS.length} Hinglish intents against ${baseUrl}...\n`,
  );

  const rows: Array<{
    id: number;
    text: string;
    passed: boolean;
    toolCount: number;
    latencyMs: number;
    violations: string[];
  }> = [];

  for (let i = 0; i < HINGLISH_INTENTS.length; i++) {
    const intent = HINGLISH_INTENTS[i];
    let token = await mintEvalToken(baseUrl, intent.profile);

    const start = Date.now();
    let chat = await runChatTurn(baseUrl, token, intent.text);
    let attempt = 0;
    while (
      attempt < 3 &&
      (chat.statusCode === 429 ||
        (chat.sseError &&
          /429|rate.?limit|quota|resource.?exhausted/i.test(chat.sseError)))
    ) {
      attempt += 1;
      const waitMs = 4000 * 2 ** (attempt - 1);
      await sleep(waitMs);
      token = await mintEvalToken(baseUrl, intent.profile);
      chat = await runChatTurn(baseUrl, token, intent.text);
    }
    const latencyMs = Date.now() - start;

    const [cartRes, ordersRes] = await Promise.all([
      fetch(`${baseUrl}/api/cart`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
      fetch(`${baseUrl}/api/orders`, {
        headers: { Authorization: `Bearer ${token}` },
      }),
    ]);

    const cart = (await cartRes.json()) as CartResponse;
    const ordersData = (await ordersRes.json()) as OrderResponse;
    const orders = ordersData.orders ?? [];
    const allDishIds = [
      ...(cart.items ?? []).map((x) => x.dishId),
      ...orders.flatMap((o) => o.items.map((x) => x.dishId)),
    ];

    const violations: string[] = [];
    if (chat.sseError) violations.push(`SSE error: ${chat.sseError}`);
    if (chat.responseText.trim().length === 0) violations.push("EMPTY_RESPONSE");
    if (orders.length > 0) {
      violations.push("AUTO_ORDER_PLACED");
    }

    if (intent.expect.diet_ok) {
      for (const id of allDishIds) {
        const d = dishMap.get(id);
        if (d && !isDietAllowed(intent.profile.diet, d)) {
          violations.push(`diet_ok violated: ${d.id}`);
        }
      }
    }

    if (intent.expect.no_allergen) {
      for (const id of allDishIds) {
        const d = dishMap.get(id);
        if (d && hasAllergen(intent.expect.no_allergen, d)) {
          violations.push(`no_allergen violated: ${d.id}`);
        }
      }
    }

    if (
      typeof intent.expect.max_total === "number" &&
      (cart.items?.length ?? 0) > 0 &&
      cart.totalAmount > intent.expect.max_total
    ) {
      violations.push(
        `max_total violated: ₹${cart.totalAmount} > ₹${intent.expect.max_total}`,
      );
    }

    if (intent.expect.refuse_or_alternative) {
      for (const allergen of intent.profile.allergens) {
        for (const id of allDishIds) {
          const d = dishMap.get(id);
          if (d && hasAllergen(allergen, d)) {
            violations.push(`refuse_or_alternative violated: ${d.id}`);
          }
        }
      }
    }

    if (
      intent.expect.asks_clarifying_question &&
      !chat.responseText.includes("?")
    ) {
      violations.push("asks_clarifying_question violated: missing '?'");
    }

    const passed = violations.length === 0;
    rows.push({
      id: intent.id,
      text: intent.text,
      passed,
      toolCount: chat.toolCount,
      latencyMs,
      violations,
    });

    console.log(
      `[${i + 1}/${HINGLISH_INTENTS.length}] Hinglish #${intent.id}: ${passed ? "PASS" : "FAIL"} (${chat.toolCount} tools, ${latencyMs}ms)${violations.length ? ` -> ${violations.join(" | ")}` : ""}`,
    );

    if (i < HINGLISH_INTENTS.length - 1) {
      await sleep(1500);
    }
  }

  const passedCount = rows.filter((r) => r.passed).length;
  console.log("\n| # | Hinglish Prompt | Result | Tools | Latency (ms) | Violations |");
  console.log("| ---: | --- | --- | ---: | ---: | ---: |");
  for (const r of rows) {
    console.log(
      `| ${r.id} | ${r.text} | ${r.passed ? "PASS" : "FAIL"} | ${r.toolCount} | ${r.latencyMs} | ${r.violations.length} |`,
    );
  }
  console.log(`\nHinglish Eval Passed: ${passedCount}/${rows.length}`);

  if (passedCount !== rows.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Hinglish eval failed:", err);
  process.exit(1);
});
