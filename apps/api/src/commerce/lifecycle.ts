import type { OrderStatus } from "@twiggy/shared";
import { HttpError } from "./errors.js";

/**
 * Strict forward-only order lifecycle:
 *   PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
 * Cancellation allowed only from PLACED or ACCEPTED.
 */
export const LIFECYCLE_SEQUENCE: readonly OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export const ALLOWED_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  PLACED: ["ACCEPTED", "CANCELLED"],
  ACCEPTED: ["PREPARING", "CANCELLED"],
  PREPARING: ["OUT_FOR_DELIVERY"],
  OUT_FOR_DELIVERY: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};

export const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "PLACED",
  "ACCEPTED",
]);

export function getNextLifecycleStatus(current: OrderStatus): OrderStatus | null {
  const index = LIFECYCLE_SEQUENCE.indexOf(current);
  if (index === -1 || index >= LIFECYCLE_SEQUENCE.length - 1) return null;
  return LIFECYCLE_SEQUENCE[index + 1] ?? null;
}

export function assertValidTransition(from: OrderStatus, to: OrderStatus): void {
  const allowed = ALLOWED_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw new HttpError(
      409,
      "INVALID_ORDER_TRANSITION",
      `Cannot transition order from ${from} to ${to}. Allowed: ${allowed.length > 0 ? allowed.join(", ") : "none (terminal state)"}.`,
    );
  }
}

export function canCancelOrder(status: OrderStatus): boolean {
  return CANCELLABLE_STATUSES.has(status);
}

export function statusTimestampColumn(status: OrderStatus): string | null {
  switch (status) {
    case "ACCEPTED":
      return "accepted_at";
    case "PREPARING":
      return "preparing_at";
    case "OUT_FOR_DELIVERY":
      return "out_for_delivery_at";
    case "DELIVERED":
      return "delivered_at";
    case "CANCELLED":
      return "cancelled_at";
    default:
      return null;
  }
}

/**
 * Deterministic 6-character alphanumeric pickup verification code derived from order UUID.
 * Shared across API verification, order tracking QR panel, and Genie chat context.
 */
export function deriveOrderPickupCode(orderId: string): string {
  const clean = orderId.replace(/[^a-f0-9]/gi, "").toUpperCase();
  const code = clean.slice(-6).padStart(6, "0");
  return `TWG-${code}`;
}
