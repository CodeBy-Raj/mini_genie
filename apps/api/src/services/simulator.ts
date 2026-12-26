import type { OrderStatus } from "@prisma/client";
import { prisma } from "../lib/prisma.js";

const ACTIVE_TRANSITIONS: Partial<Record<OrderStatus, OrderStatus>> = {
  PLACED: "ACCEPTED",
  ACCEPTED: "PREPARING",
  PREPARING: "OUT_FOR_DELIVERY",
  OUT_FOR_DELIVERY: "DELIVERED",
};

export async function tickOrderStatuses(now = new Date()): Promise<number> {
  const intervalMs = Number(process.env.ORDER_SIM_INTERVAL_MS ?? 15000);
  const cutoff = new Date(now.getTime() - intervalMs);

  const dueOrders = await prisma.order.findMany({
    where: {
      status: { in: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] },
      statusUpdatedAt: { lte: cutoff },
    },
    select: { id: true, status: true },
  });

  let updatedCount = 0;
  for (const order of dueOrders) {
    const nextStatus = ACTIVE_TRANSITIONS[order.status];
    if (!nextStatus) continue;
    await prisma.order.update({
      where: { id: order.id },
      data: {
        status: nextStatus,
        statusUpdatedAt: now,
      },
    });
    updatedCount += 1;
  }

  return updatedCount;
}

export function startOrderSimulator(): NodeJS.Timeout {
  const intervalMs = Number(process.env.ORDER_SIM_INTERVAL_MS ?? 15000);
  const timer = setInterval(() => {
    tickOrderStatuses().catch((err) => {
      console.error("Order simulator tick failed:", err);
    });
  }, intervalMs);

  timer.unref();
  return timer;
}
