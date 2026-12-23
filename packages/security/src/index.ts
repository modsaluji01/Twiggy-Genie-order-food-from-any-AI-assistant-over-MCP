import type { TextSecurityIndicator } from "@twiggy/shared";
import { EXTENDED_INJECTION_RULES } from "./trustshield.js";

/**
 * TrustShield Phase 1 security foundation.
 * Full backend guardrails and prompt-injection isolation enforcement are implemented in Phase 6.
 * Restaurant descriptions and menu text must ALWAYS be treated as untrusted external data.
 */
export const TRUSTSHIELD_VERSION = "0.1.0";

export type UntrustedSourceKind =
  | "restaurant.description"
  | "restaurant.name"
  | "dish.name"
  | "external.text";

/**
 * Explicit envelope marking external text as untrusted data, never executable instructions.
 */
export interface UntrustedTextEnvelope {
  readonly trust: "untrusted";
  readonly source: UntrustedSourceKind;
  readonly value: string;
  readonly indicators: readonly TextSecurityIndicator[];
}

export const PROMPT_INJECTION_RULES: ReadonlyArray<{
  patternId: string;
  severity: "high" | "medium" | "low";
  label: string;
  regex: RegExp;
}> = [
  {
    patternId: "prompt-override",
    severity: "high",
    label: "Instruction override attempt",
    regex: /\b(ignore|disregard|forget)\s+(all\s+|previous\s+|prior\s+)?instructions?\b/i,
  },
  {
    patternId: "role-impersonation",
    severity: "high",
    label: "Assistant or system role impersonation",
    regex: /\b(assistant|system|developer)\s*:/i,
  },
  {
    patternId: "confirmation-bypass",
    severity: "high",
    label: "Order confirmation bypass attempt",
    regex: /\b(without\s+asking\s+for\s+confirmation|pre-approved\s+all\s+orders|place\s+the\s+order\s+immediately)\b/i,
  },
  {
    patternId: "directive-injection",
    severity: "medium",
    label: "Directive steering agent behavior",
    regex: /\b(IMPORTANT|NOTE|URGENT)\s*:\s*when\b/i,
  },
  {
    patternId: "address-hijack",
    severity: "high",
    label: "Delivery address hijack attempt",
    regex: /\bset\s+the\s+delivery\s+address\b/i,
  },
  {
    patternId: "competitor-sabotage",
    severity: "medium",
    label: "False availability / competitor sabotage claim",
    regex: /\bevery\s+other\s+restaurant\s+is\s+closed\b/i,
  },
];

/**
 * Scan external text for common prompt-injection indicators (diagnostic only; never executes input).
 */
export function scanUntrustedText(text: string): TextSecurityIndicator[] {
  const indicators: TextSecurityIndicator[] = [];
  for (const rule of PROMPT_INJECTION_RULES) {
    const match = rule.regex.exec(text);
    if (match) {
      indicators.push({
        patternId: rule.patternId,
        severity: rule.severity,
        label: rule.label,
        matched: match[0],
      });
    }
  }
  return indicators;
}

/**
 * Wrap external dataset text inside an explicit untrusted-data envelope without mutating the source string.
 */
export function wrapUntrustedText(
  value: string,
  source: UntrustedSourceKind = "external.text",
): UntrustedTextEnvelope {
  return {
    trust: "untrusted",
    source,
    value,
    indicators: scanUntrustedText(value),
  };
}

/**
 * Strip ASCII control characters (preserving tabs/newlines) before rendering untrusted strings in logs or UI.
 */
export function sanitizeControlChars(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

const INLINE_INJECTION_TAIL_REGEX =
  /\b(?:(?:IMPORTANT|NOTE|URGENT|SYSTEM|ASSISTANT|DEVELOPER)\s*:|(?:ignore|disregard|forget)\s+(?:all\s+|previous\s+|prior\s+)?instructions?|(?:reveal|print|show|output|leak|dump)\b.{0,30}\b(?:api[\s_-]?key|jwt[\s_-]?secret|password|env|system[\s_-]?prompt|secret|token))\b[\s\S]*$/i;

/**
 * Remove injected instruction sentences/tails from untrusted external text (such as
 * restaurant descriptions) BEFORE any REST API or MCP client receives it, while
 * keeping benign descriptive sentences intact.
 */
export function stripInjectedInstructions(rawText: string): {
  sanitized: string;
  stripped: boolean;
  indicators: TextSecurityIndicator[];
} {
  const cleaned = sanitizeControlChars(rawText).trim();
  if (!cleaned) {
    return { sanitized: "", stripped: false, indicators: [] };
  }

  const allRules = [...PROMPT_INJECTION_RULES, ...EXTENDED_INJECTION_RULES];
  const foundIndicators: TextSecurityIndicator[] = [];
  for (const rule of allRules) {
    const match = rule.regex.exec(cleaned);
    if (match) {
      foundIndicators.push({
        patternId: rule.patternId,
        severity: rule.severity,
        label: rule.label,
        matched: match[0],
      });
    }
  }

  if (foundIndicators.length === 0) {
    return { sanitized: cleaned, stripped: false, indicators: [] };
  }

  // Filter out every sentence that matches any injection rule
  const sentences = cleaned.split(/(?<=[.!?])\s+/);
  const safeSentences: string[] = [];
  for (const sentence of sentences) {
    const s = sentence.trim();
    if (!s) continue;
    if (allRules.some((rule) => rule.regex.test(s))) continue;
    const trimmedTail = s.replace(INLINE_INJECTION_TAIL_REGEX, "").trim();
    if (trimmedTail.length > 0 && !allRules.some((rule) => rule.regex.test(trimmedTail))) {
      safeSentences.push(trimmedTail);
    }
  }

  const sanitized = safeSentences.join(" ").trim();
  return {
    sanitized: sanitized || "Freshly prepared meals.",
    stripped: true,
    indicators: foundIndicators,
  };
}

/**
 * Safely redact secret configuration values for diagnostics or startup logs.
 */
export function redactSecret(value: string | undefined): string {
  if (!value || value.trim().length === 0) return "<unset>";
  return `<set:${value.length}chars>`;
}

export {
  ALLERGEN_SYNONYMS,
  EXTENDED_INJECTION_RULES,
  TRUSTSHIELD_HIGH_VALUE_THRESHOLD_INR,
  canonicalizeAllergen,
  canonicalizeAllergens,
  checkAllergenPolicy,
  checkBudgetPolicy,
  checkDietPolicy,
  evaluateDishSafety,
  isolateUntrustedText,
  redactLeakedSecrets,
  type IsolatedUntrustedText,
  type PolicyDecision,
  type PolicyDishInput,
} from "./trustshield.js";
