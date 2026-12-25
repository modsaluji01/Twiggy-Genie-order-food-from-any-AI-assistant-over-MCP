import type { DishRow, QueryExecutor, UserProfileRow } from "@twiggy/database";
import {
  TRUSTSHIELD_HIGH_VALUE_THRESHOLD_INR,
  checkBudgetPolicy,
  evaluateDishSafety,
  isolateUntrustedText,
  scanUntrustedText,
  type PolicyDecision,
} from "@twiggy/security";
import type { Diet } from "@twiggy/shared";
import { writeAuditLog } from "../auth/repository.js";
import { HttpError } from "./errors.js";

export interface TrustShieldProfile {
  diet: Diet;
  allergens: string[];
  city: string;
  budget: number;
}

export interface SecurityAuditRecord {
  userId: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

export async function loadTrustShieldProfile(
  executor: QueryExecutor,
  userId: string,
): Promise<TrustShieldProfile> {
  const res = await executor.query<UserProfileRow>(
    `SELECT diet, allergens, city, default_budget FROM user_profiles WHERE user_id = $1 LIMIT 1`,
    [userId],
  );
  const row = res.rows[0];
  if (!row) {
    throw new HttpError(404, "PROFILE_NOT_FOUND", "User profile is required for TrustShield policy checks.");
  }
  return {
    diet: row.diet,
    allergens: Array.isArray(row.allergens) ? row.allergens : [],
    city: row.city.trim(),
    budget: Number(row.default_budget),
  };
}

/**
 * Enforce strict city matching between the authenticated user's profile city
 * and the restaurant's city so orders cannot cross cities.
 */
export function checkCityMatchPolicy(
  userCity: string,
  restaurantCity: string,
  restaurantName: string,
): { allowed: boolean; code?: string; reason?: string; details?: Record<string, unknown> } {
  const normalizedUserCity = userCity.trim().toLowerCase();
  const normalizedRestCity = restaurantCity.trim().toLowerCase();
  if (!normalizedUserCity || !normalizedRestCity) {
    return {
      allowed: false,
      code: "CITY_MISMATCH",
      reason: "City information is missing. Verify your profile city before ordering.",
      details: { userCity, restaurantCity, restaurantName },
    };
  }
  if (normalizedUserCity !== normalizedRestCity) {
    return {
      allowed: false,
      code: "CITY_MISMATCH",
      reason: `You can only order from restaurants in ${userCity} (your profile city). ${restaurantName} is in ${restaurantCity}. Update your delivery city in Profile to order there.`,
      details: { userCity, restaurantCity, restaurantName },
    };
  }
  return { allowed: true };
}

export function checkDishRowSafety(
  profile: TrustShieldProfile,
  dish: Pick<DishRow, "id" | "external_id" | "name" | "veg_type" | "jain_friendly" | "allergens" | "price">,
): PolicyDecision {
  return evaluateDishSafety(profile, {
    id: dish.id,
    externalId: dish.external_id,
    name: dish.name,
    vegType: dish.veg_type,
    jainFriendly: dish.jain_friendly,
    allergens: dish.allergens,
    price: Number(dish.price),
  });
}

export function mapPolicyDecisionToHttpError(decision: PolicyDecision): HttpError {
  const code = decision.code ?? "TRUSTSHIELD_BLOCKED";
  const status = code === "HIGH_VALUE_CONFIRMATION_REQUIRED" ? 409 : 422;
  return new HttpError(status, code, decision.reason ?? "Blocked by TrustShield policy.");
}

export function checkOrderBudgetDecision(
  totalAmount: number,
  userBudget: number,
  highValueApproved?: boolean,
) {
  return checkBudgetPolicy(totalAmount, userBudget, { highValueApproved });
}

export function sanitizeRestaurantDescriptionForLlm(description: string) {
  const baseIndicators = scanUntrustedText(description);
  return isolateUntrustedText(description, baseIndicators);
}

export async function recordSecurityEvent(
  db: QueryExecutor,
  event: SecurityAuditRecord,
): Promise<void> {
  try {
    await writeAuditLog(db, {
      userId: event.userId,
      action: event.action,
      resourceType: event.resourceType,
      resourceId: event.resourceId ?? null,
      metadata: event.metadata ?? {},
      ipAddress: event.ipAddress ?? null,
    });
  } catch {
    // Audit write failures must never leak secrets or mask the original policy block
  }
}

export { TRUSTSHIELD_HIGH_VALUE_THRESHOLD_INR };
