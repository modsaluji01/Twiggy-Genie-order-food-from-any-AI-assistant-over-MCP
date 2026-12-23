import { canonicalizeAllergens } from "@twiggy/security";
import type { CartCharges } from "@twiggy/shared";

/**
 * Deterministic INR pricing schedule:
 *  - subtotal: sum(unitPrice * quantity) read from authoritative DB dish prices
 *  - deliveryFee: 0 when empty; else 25 + ceil(distanceKm) * 5, capped at 90
 *  - platformFee: 0 when empty; else flat 5
 *  - taxAmount: round(subtotal * 0.05) (5% GST)
 *  - totalAmount: subtotal + deliveryFee + platformFee + taxAmount
 */
export function calculateCharges(
  items: ReadonlyArray<{ unitPrice: number; quantity: number }>,
  distanceKm: number = 0,
): CartCharges {
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  if (subtotal <= 0) {
    return {
      subtotal: 0,
      deliveryFee: 0,
      platformFee: 0,
      taxAmount: 0,
      totalAmount: 0,
      currency: "INR",
    };
  }

  const safeDistance = Math.max(0, Number.isFinite(distanceKm) ? distanceKm : 0);
  const deliveryFee = Math.min(90, 25 + Math.ceil(safeDistance) * 5);
  const platformFee = 5;
  const taxAmount = Math.round(subtotal * 0.05);
  const totalAmount = subtotal + deliveryFee + platformFee + taxAmount;

  return {
    subtotal,
    deliveryFee,
    platformFee,
    taxAmount,
    totalAmount,
    currency: "INR",
  };
}

/**
 * Single source of truth: delegate allergen synonym canonicalization to @twiggy/security
 * so SQL menu filtering and TrustShield policy checks never drift.
 */
export function normalizeAllergenFilter(values: readonly string[]): string[] {
  return canonicalizeAllergens(values);
}
