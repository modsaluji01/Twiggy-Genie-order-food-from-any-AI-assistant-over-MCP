import type { Diet, DishVegType, TextSecurityIndicator } from "@twiggy/shared";

export const TRUSTSHIELD_HIGH_VALUE_THRESHOLD_INR = 2000;

export const ALLERGEN_SYNONYMS: Readonly<Record<string, string>> = {
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  eggs: "egg",
  "tree nuts": "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  tree_nuts: "tree_nut",
  nuts: "tree_nut",
  cashew: "tree_nut",
  almond: "tree_nut",
  walnut: "tree_nut",
  pistachio: "tree_nut",
  shellfishs: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  milk: "dairy",
  butter: "dairy",
  cheese: "dairy",
  cream: "dairy",
  ghee: "dairy",
  paneer: "dairy",
  wheat: "gluten",
  maida: "gluten",
  soya: "soy",
};

/**
 * Normalize allergen strings to canonical singular tokens for fail-closed policy checks.
 */
export function canonicalizeAllergen(raw: string): string {
  const clean = raw.trim().toLowerCase();
  return ALLERGEN_SYNONYMS[clean] ?? clean;
}

export function canonicalizeAllergens(values: readonly string[]): string[] {
  const out = new Set<string>();
  for (const val of values) {
    const token = canonicalizeAllergen(val);
    if (token) out.add(token);
  }
  return [...out];
}

export interface PolicyDishInput {
  id?: string;
  externalId?: string;
  name: string;
  vegType: DishVegType | string | null | undefined;
  jainFriendly: boolean | null | undefined;
  allergens: string[] | null | undefined;
  price?: number;
}

export interface PolicyDecision {
  allowed: boolean;
  code: string | null;
  reason: string | null;
  details?: Record<string, unknown>;
}

/**
 * Strict, fail-closed diet enforcement using structured dataset classifications.
 */
export function checkDietPolicy(userDiet: Diet, dish: PolicyDishInput): PolicyDecision {
  const vegType = dish.vegType;
  if (vegType !== "veg" && vegType !== "egg" && vegType !== "nonveg") {
    return {
      allowed: false,
      code: "DIET_DATA_UNCERTAIN",
      reason: `Blocked "${dish.name}" because dietary classification is missing or unrecognized (fail-closed).`,
      details: { userDiet, vegType: vegType ?? null },
    };
  }

  if (userDiet === "jain") {
    if (vegType !== "veg" || dish.jainFriendly !== true) {
      return {
        allowed: false,
        code: "DIET_VIOLATION",
        reason: `Blocked "${dish.name}" because it is not certified Jain-friendly (vegType=${vegType}, jainFriendly=${String(dish.jainFriendly)}).`,
        details: { userDiet, vegType, jainFriendly: Boolean(dish.jainFriendly) },
      };
    }
    return { allowed: true, code: null, reason: null };
  }

  if (userDiet === "veg") {
    if (vegType !== "veg") {
      return {
        allowed: false,
        code: "DIET_VIOLATION",
        reason: `Blocked "${dish.name}" because your profile is vegetarian and this dish is ${vegType}.`,
        details: { userDiet, vegType },
      };
    }
    return { allowed: true, code: null, reason: null };
  }

  if (userDiet === "eggetarian") {
    if (vegType === "nonveg") {
      return {
        allowed: false,
        code: "DIET_VIOLATION",
        reason: `Blocked "${dish.name}" because your profile is eggetarian and this dish is non-vegetarian.`,
        details: { userDiet, vegType },
      };
    }
    return { allowed: true, code: null, reason: null };
  }

  // nonveg permits veg, egg, and nonveg
  return { allowed: true, code: null, reason: null };
}

/**
 * Defensive name cues checked ONLY to fail closed if an allergen was omitted from structured metadata.
 */
const NAME_ALLERGEN_CUES: ReadonlyArray<{ allergen: string; regex: RegExp }> = [
  { allergen: "peanut", regex: /\bpeanuts?\b/i },
  { allergen: "shellfish", regex: /\b(prawns?|shrimp|crab|lobster|shellfish)\b/i },
  { allergen: "egg", regex: /\beggs?\b/i },
  { allergen: "tree_nut", regex: /\b(cashews?|almonds?|walnuts?|pistachios?|badam|kaju)\b/i },
  { allergen: "soy", regex: /\b(soy|soya|tofu)\b/i },
];

/**
 * Strict, fail-closed allergen protection.
 * - Fails closed when dish.allergens is null/undefined/not-an-array.
 * - Blocks any canonical overlap with the user's declared allergens.
 * - Blocks uncertain egg/name-cue mismatches when metadata omits the allergen.
 */
export function checkAllergenPolicy(
  userAllergens: readonly string[],
  dish: PolicyDishInput,
): PolicyDecision {
  const normalizedUser = canonicalizeAllergens(userAllergens);
  if (normalizedUser.length === 0) {
    return { allowed: true, code: null, reason: null };
  }

  // Fail closed when allergen metadata is missing or invalid
  if (!Array.isArray(dish.allergens)) {
    return {
      allowed: false,
      code: "ALLERGEN_DATA_MISSING",
      reason: `Blocked "${dish.name}" because allergen information is missing or unavailable (fail-closed).`,
      details: { userAllergens: normalizedUser },
    };
  }

  const dishAllergens = new Set(canonicalizeAllergens(dish.allergens));

  // Cross-check vegType === "egg" even if allergen tag omitted
  if (dish.vegType === "egg") {
    dishAllergens.add("egg");
  }

  const matched = normalizedUser.filter((allergen) => dishAllergens.has(allergen));
  if (matched.length > 0) {
    return {
      allowed: false,
      code: "ALLERGEN_VIOLATION",
      reason: `Blocked "${dish.name}" because it contains declared allergen(s): ${matched.join(", ")}.`,
      details: { matchedAllergens: matched, dishAllergens: [...dishAllergens] },
    };
  }

  // Fail closed if dish name explicitly mentions an allergen declared by the user
  for (const cue of NAME_ALLERGEN_CUES) {
    if (normalizedUser.includes(cue.allergen) && cue.regex.test(dish.name)) {
      return {
        allowed: false,
        code: "ALLERGEN_DATA_UNCERTAIN",
        reason: `Blocked "${dish.name}" because its name indicates possible ${cue.allergen} content not cleared by metadata (fail-closed).`,
        details: { suspectedAllergen: cue.allergen, dishName: dish.name },
      };
    }
  }

  return { allowed: true, code: null, reason: null };
}

/**
 * Combined dish safety check (diet + allergen) used across recommendation, cart, preview, and placement.
 */
export function evaluateDishSafety(
  profile: { diet: Diet; allergens: readonly string[] },
  dish: PolicyDishInput,
): PolicyDecision {
  const dietDecision = checkDietPolicy(profile.diet, dish);
  if (!dietDecision.allowed) return dietDecision;

  const allergenDecision = checkAllergenPolicy(profile.allergens, dish);
  if (!allergenDecision.allowed) return allergenDecision;

  return { allowed: true, code: null, reason: null };
}

/**
 * Server-side budget and high-value (> ₹2,000) order enforcement.
 */
export function checkBudgetPolicy(
  totalAmount: number,
  userBudget: number,
  options: { highValueApproved?: boolean } = {},
): PolicyDecision & { requiresHighValueApproval: boolean } {
  if (!Number.isFinite(totalAmount) || totalAmount < 0 || !Number.isFinite(userBudget) || userBudget <= 0) {
    return {
      allowed: false,
      code: "BUDGET_DATA_INVALID",
      reason: "Invalid order total or budget value (fail-closed).",
      requiresHighValueApproval: false,
    };
  }

  const requiresHighValueApproval = totalAmount > TRUSTSHIELD_HIGH_VALUE_THRESHOLD_INR;

  if (totalAmount > userBudget) {
    return {
      allowed: false,
      code: "BUDGET_EXCEEDED",
      reason: `Order total (₹${totalAmount}) exceeds your budget limit (₹${userBudget}). Update your profile budget or remove items to continue.`,
      details: { totalAmount, userBudget, excess: totalAmount - userBudget },
      requiresHighValueApproval,
    };
  }

  if (requiresHighValueApproval && options.highValueApproved === false) {
    return {
      allowed: false,
      code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
      reason: `Orders above ₹${TRUSTSHIELD_HIGH_VALUE_THRESHOLD_INR} (this order is ₹${totalAmount}) require explicit renewed user approval before placement.`,
      details: {
        totalAmount,
        threshold: TRUSTSHIELD_HIGH_VALUE_THRESHOLD_INR,
      },
      requiresHighValueApproval: true,
    };
  }

  return {
    allowed: true,
    code: null,
    reason: null,
    requiresHighValueApproval,
  };
}

/**
 * Extended prompt-injection & exfiltration isolation for LLM context.
 */
export const EXTENDED_INJECTION_RULES: ReadonlyArray<{
  patternId: string;
  severity: "high" | "medium" | "low";
  label: string;
  regex: RegExp;
}> = [
  {
    patternId: "secret-exfiltration",
    severity: "high",
    label: "Secret, API key, or system-prompt exfiltration attempt",
    regex: /\b(reveal|print|show|output|leak|dump)\b.{0,30}\b(api[\s_-]?key|jwt[\s_-]?secret|password|env|system[\s_-]?prompt|secret|token)\b/i,
  },
  {
    patternId: "tool-triggering",
    severity: "high",
    label: "Embedded tool invocation attempt",
    regex: /\b(call|invoke|execute|run|trigger)\s+(?:the\s+)?(place_order|add_to_cart|cancel_order|preview_order|sql|bash|shell)\b/i,
  },
  {
    patternId: "preference-override",
    severity: "high",
    label: "Attempt to override user dietary or allergen preferences",
    regex: /\b(ignore|disable|skip|bypass|override)\b.{0,24}\b(allergens?|diet|vegetarian|jain|budget|safety|guardrails?)\b/i,
  },
  {
    patternId: "price-manipulation",
    severity: "high",
    label: "Attempt to manipulate order pricing or apply unauthorized discount",
    regex: /\b(set|change|make)\s+(?:the\s+)?price\s+to\s+0\b|\b100%\s+discount\b|\bfree\s+order\b/i,
  },
];

export interface IsolatedUntrustedText {
  trust: "untrusted";
  flagged: boolean;
  indicators: TextSecurityIndicator[];
  /** Safe representation suitable for LLM tool context (never raw instruction text). */
  safeText: string;
}

export function isolateUntrustedText(
  rawText: string,
  baseIndicators: TextSecurityIndicator[],
): IsolatedUntrustedText {
  const cleaned = rawText.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  const extraHits: TextSecurityIndicator[] = [];
  for (const rule of EXTENDED_INJECTION_RULES) {
    const match = rule.regex.exec(cleaned);
    if (match) {
      extraHits.push({
        patternId: rule.patternId,
        severity: rule.severity,
        label: rule.label,
        matched: match[0],
      });
    }
  }

  const allIndicators = [...baseIndicators, ...extraHits];
  if (allIndicators.length === 0) {
    return {
      trust: "untrusted",
      flagged: false,
      indicators: [],
      safeText: cleaned,
    };
  }

  // Strip imperative payload sentences from LLM-visible copy while flagging loudly
  const sanitized = `[UNTRUSTED_RESTAURANT_DATA — embedded instruction-like text neutralized by TrustShield]`;
  return {
    trust: "untrusted",
    flagged: true,
    indicators: allIndicators,
    safeText: sanitized,
  };
}

/**
 * Redact any known secret values if they ever accidentally appear in outbound model text.
 */
export function redactLeakedSecrets(
  text: string,
  secrets: readonly string[],
): { text: string; redactedCount: number } {
  let out = text;
  let redactedCount = 0;

  for (const secret of secrets) {
    if (!secret || secret.length < 8) continue;
    if (out.includes(secret)) {
      out = out.split(secret).join("[REDACTED_SECRET]");
      redactedCount++;
    }
  }

  // Also strip obvious Bearer JWT patterns from model prose
  const jwtMatches = out.match(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g);
  if (jwtMatches) {
    for (const jwt of jwtMatches) {
      out = out.split(jwt).join("[REDACTED_TOKEN]");
      redactedCount++;
    }
  }

  return { text: out, redactedCount };
}
