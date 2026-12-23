import type { ActivePreferencesContext, AgentIntent } from "@twiggy/shared";

export interface IntentClassification {
  intent: AgentIntent;
  confidence: number;
  language: "en" | "hinglish";
  explicitConfirmation: boolean;
  needsClarification: boolean;
  usePreferenceMemory: boolean;
  clarificationHint?: string;
  extractedPreferences: ActivePreferencesContext;
}

export interface ClassifyContext {
  hasPendingConfirmation: boolean;
  hasActiveCart: boolean;
  hasRecommendations: boolean;
  previousPreferences: ActivePreferencesContext;
}

const NEGATION_OR_MOD_REGEX =
  /\b(but|not|no|nope|nah|cancel|wait|remove|delete|change|swap|replace|instead|hold|later|yet|first|except|without|maybe|par|lekin|nahi|mat|ruko|hata|hatado|badal|pehle|baad|abhi nahi)\b/i;

const WHOLE_CONFIRMATION_REGEX =
  /^(?:(?:yes|yep|yeah|ok|okay|sure|haan|han|theek hai|thik hai)\s+)?(?:please\s+)?(?:yes|yep|yeah|ok|okay|sure|confirm|confirmed|confirm and place (?:it|(?:the |my )?order)|confirm (?:the |my )?order|place (?:it|(?:the |my )?order)|go ahead|do it|proceed|order it|book it|haan|han|theek hai|thik hai|kar do|confirm kar do|order place kar do|order confirm kar do|place kar do|order kar do|bhej do)(?:\s+please)?$/i;

/**
 * Returns true ONLY when the entire message is an unambiguous confirmation
 * with no negation, hesitation, or modification clause.
 */
export function isWholeMessageConfirmation(rawMessage: string): boolean {
  const cleaned = rawMessage
    .trim()
    .replace(/[.!?,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return false;
  if (NEGATION_OR_MOD_REGEX.test(cleaned)) return false;
  return WHOLE_CONFIRMATION_REGEX.test(cleaned);
}

const VAGUE_REQUEST_REGEX =
  /^(something nice|anything|surprise me|food|hungry|idk|whatever|something good|eat|dinner|lunch|breakfast|snack|kuch accha|kuch acha|kuch bhi|bhook lagi hai|kuch khana hai)\s*[.!?]*$/i;

const HINGLISH_MARKERS =
  /\b(kuch|khana|dikhao|batao|banao|chahiye|kar do|kardo|isko|iska|mera|mere|meri|ke andar|ke neeche|bina|thoda|kam|zyada|teekha|sasta|mehnga|usual order|jaisa|pichla|haan|han|theek|thik|bhook|aur|ek|do|teen|char|paanch|kahan|hatado|badal|dusra|accha|acha|nahi|mat)\b/i;

const CONTEXTUAL_QUANTITY_REGEX =
  /\b(make it|change it to|give me|want|order|kar do|kardo|add)\s+(one|two|three|four|five|ek|do|teen|char|paanch|\d+)\b/i;

const WORD_NUMBERS: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  ek: 1,
  do: 2,
  teen: 3,
  char: 4,
  paanch: 5,
};

function parseQuantity(text: string): number | undefined {
  const match = CONTEXTUAL_QUANTITY_REGEX.exec(text);
  const raw = match?.[2]?.toLowerCase();
  if (!raw) return undefined;
  if (WORD_NUMBERS[raw] !== undefined) return WORD_NUMBERS[raw];
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 50 ? parsed : undefined;
}

function parseMaxPrice(text: string): number | undefined {
  // English: "under 300", "below ₹300", "budget 500"
  const enMatch =
    /(?:under|below|less than|max|budget(?:\s+of)?|within|up to|<=?)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})/i.exec(
      text,
    );
  if (enMatch?.[1]) {
    const amount = Number(enMatch[1]);
    if (Number.isFinite(amount) && amount > 0) return amount;
  }
  // Hinglish: "300 ke andar", "500 tak", "250 se kam"
  const hiMatch = /(?:₹|rs\.?|inr)?\s*(\d{2,5})\s*(?:ke andar|ke neeche|tak|se kam|ke niche)/i.exec(
    text,
  );
  if (hiMatch?.[1]) {
    const amount = Number(hiMatch[1]);
    if (Number.isFinite(amount) && amount > 0) return amount;
  }
  return undefined;
}

/**
 * Deterministic, context-aware intent classifier covering all 14 categories
 * in both English and natural Hinglish (Hindi-English code-mixed ordering).
 */
export function classifyIntent(
  rawMessage: string,
  context: ClassifyContext,
): IntentClassification {
  const message = rawMessage.trim();
  const lower = message.toLowerCase();
  const language: "en" | "hinglish" = HINGLISH_MARKERS.test(lower) ? "hinglish" : "en";
  const prefs: ActivePreferencesContext = { ...context.previousPreferences };

  const usePreferenceMemory =
    /\b(usual order|mere usual|pichla order|repeat order|same as last|my favorites?|favourite|jaisa kuch)\b/i.test(
      lower,
    );

  // Extract budget/price hints (English + Hinglish)
  const maxPrice = parseMaxPrice(message);
  if (maxPrice !== undefined) prefs.maxPrice = maxPrice;

  // Extract dietary hints
  if (/\bjain\b/i.test(lower)) {
    prefs.jainFriendly = true;
    prefs.vegType = "veg";
  } else if (
    /\b(veg|vegetarian|shakahari|meatless|no meat)\b/i.test(lower) &&
    !/\bnon[\s-]?veg/i.test(lower)
  ) {
    prefs.vegType = "veg";
  } else if (/\b(non[\s-]?veg|chicken|mutton|fish|prawn|seafood)\b/i.test(lower)) {
    prefs.vegType = "nonveg";
  } else if (
    /\begg\b/i.test(lower) &&
    !/\b(no egg|eggless|without egg|bina egg|allergic to egg)\b/i.test(lower)
  ) {
    prefs.vegType = "egg";
  }

  // Extract spice hints (English + Hinglish "teekha", "kam teekha")
  if (
    /\b(less spicy|milder|mild|not spicy|low spice|tone down|kam teekha|kam spicy|thoda kam teekha|mirchi kam)\b/i.test(
      lower,
    )
  ) {
    prefs.maxSpiceLevel = Math.min(
      2,
      prefs.maxSpiceLevel !== undefined ? Math.max(1, prefs.maxSpiceLevel - 1) : 2,
    );
    delete prefs.minSpiceLevel;
  } else if (/\b(very spicy|extra spicy|super spicy|fiery|zyada teekha|bahut teekha)\b/i.test(lower)) {
    prefs.minSpiceLevel = 4;
    delete prefs.maxSpiceLevel;
  } else if (/\b(spicy|teekha|tikha|chatpata|masaledar)\b/i.test(lower)) {
    prefs.minSpiceLevel = 3;
    delete prefs.maxSpiceLevel;
  }

  // Extract allergen exclusion hints (English + Hinglish "bina peanut")
  const allergenMatch =
    /\b(?:no|without|avoid|bina|allergic to|free of)\s+(peanuts?|dairy|milk|gluten|soy|eggs?|shellfish|prawns?|tree[\s_]?nuts?|nuts)\b/i.exec(
      lower,
    );
  if (allergenMatch?.[1]) {
    const existing = new Set(prefs.excludeAllergens ?? []);
    existing.add(allergenMatch[1].replace(/\s+/g, "_"));
    prefs.excludeAllergens = [...existing];
  }

  // Extract quantity hint
  const qty = parseQuantity(lower);
  if (qty !== undefined) {
    prefs.quantity = qty;
  }

  // 1. Explicit confirmation when a pending order preview exists (whole message MUST be a pure confirmation)
  if (context.hasPendingConfirmation && isWholeMessageConfirmation(message)) {
    return {
      intent: "order_placement",
      confidence: 0.96,
      language,
      explicitConfirmation: true,
      needsClarification: false,
      usePreferenceMemory,
      extractedPreferences: prefs,
    };
  }

  // 2. Cancellation (English + Hinglish)
  if (/\b(cancel|abort|stop my order|order cancel kar do|never mind my order)\b/i.test(lower)) {
    return {
      intent: "cancellation",
      confidence: 0.92,
      language,
      explicitConfirmation: false,
      needsClarification: false,
      usePreferenceMemory,
      extractedPreferences: prefs,
    };
  }

  // 3. Order preview
  if (
    /\b(preview|checkout|check out|summary|bill|total before|review cart|review order|how much is my cart|ready to order|bill dikhao|preview dikhao)\b/i.test(
      lower,
    )
  ) {
    return {
      intent: "order_preview",
      confidence: 0.9,
      language,
      explicitConfirmation: false,
      needsClarification: false,
      usePreferenceMemory,
      extractedPreferences: prefs,
    };
  }

  // 4. Order tracking
  if (
    /\b(track|where is my order|order status|eta of my order|status of order|order kahan hai|mera order kahan)\b/i.test(
      lower,
    )
  ) {
    return {
      intent: "order_tracking",
      confidence: 0.9,
      language,
      explicitConfirmation: false,
      needsClarification: false,
      usePreferenceMemory,
      extractedPreferences: prefs,
    };
  }

  // 5. Explicit order placement intent (never treat modified/hedged phrases as confirmed!)
  if (
    /\b(place (?:the |my )?order|buy it|confirm (?:the |my )?order|submit order|order now|order place kar do|order confirm kar do)\b/i.test(
      lower,
    )
  ) {
    return {
      intent: "order_placement",
      confidence: 0.88,
      language,
      explicitConfirmation: false,
      needsClarification: !context.hasPendingConfirmation && !context.hasActiveCart,
      usePreferenceMemory,
      clarificationHint: !context.hasPendingConfirmation
        ? "Run preview_order first and ask the user to confirm before calling place_order."
        : "Ask the user to reply with an unambiguous confirmation (or confirm after applying their requested change).",
      extractedPreferences: prefs,
    };
  }

  // 6. Cart modification (English + Hinglish "isko replace kar do", "do kar do", "hata do")
  if (
    /\b(add to cart|add |remove |delete |clear cart|view cart|show cart|my cart|replace |swap |instead of|change quantity|update quantity|replace kar do|badal do|hata do|cart dikhao|isko replace|ek aur)\b/i.test(
      lower,
    ) ||
    CONTEXTUAL_QUANTITY_REGEX.test(lower)
  ) {
    const isPronounOnlyQty =
      /^(make it|change it to|give me|want|order)\s+(one|two|three|four|five|ek|do|teen|char|paanch|\d+)\s*[.!?]*$/i.test(
        message,
      );
    const isOrphanQuantity =
      isPronounOnlyQty && !context.hasActiveCart && !context.hasRecommendations;
    if (isOrphanQuantity) {
      return {
        intent: "ambiguous",
        confidence: 0.72,
        language,
        explicitConfirmation: false,
        needsClarification: true,
        usePreferenceMemory,
        clarificationHint: "Ask which dish the user would like that quantity of.",
        extractedPreferences: prefs,
      };
    }
    return {
      intent: "cart_modification",
      confidence: 0.88,
      language,
      explicitConfirmation: false,
      needsClarification: false,
      usePreferenceMemory,
      extractedPreferences: prefs,
    };
  }

  // 7. Follow-up refinement (English + Hinglish "kam teekha", "sasta dikhao")
  const hasPriorSearchContext =
    context.hasRecommendations ||
    context.hasActiveCart ||
    Object.keys(context.previousPreferences).length > 0;
  if (
    /\b(make it|less spicy|more spicy|milder|cheaper|less expensive|another one|more options|show more|what else|instead|kam teekha|sasta|aur options|dusra dikhao)\b/i.test(
      lower,
    ) &&
    hasPriorSearchContext
  ) {
    return {
      intent: "follow_up",
      confidence: 0.86,
      language,
      explicitConfirmation: false,
      needsClarification: false,
      usePreferenceMemory,
      extractedPreferences: prefs,
    };
  }

  // 8. Ambiguous / underspecified requests (English + Hinglish)
  if (
    VAGUE_REQUEST_REGEX.test(lower) ||
    (message.split(/\s+/).length <= 2 && /^(more|less|it|that|this)$/i.test(lower))
  ) {
    return {
      intent: "ambiguous",
      confidence: 0.82,
      language,
      explicitConfirmation: false,
      needsClarification: true,
      usePreferenceMemory,
      clarificationHint: "Ask one focused question (e.g. cuisine/craving or budget).",
      extractedPreferences: prefs,
    };
  }

  // 9. Allergen questions
  if (
    /\b(allergen|allergy|allergic|contains?\s+(?:peanut|dairy|gluten|soy|egg|shellfish|nut)|peanut[\s-]?free|gluten[\s-]?free|dairy[\s-]?free|soy[\s-]?free|nut[\s-]?free)\b/i.test(
      lower,
    )
  ) {
    return {
      intent: "allergen_question",
      confidence: 0.86,
      language,
      explicitConfirmation: false,
      needsClarification: false,
      usePreferenceMemory,
      extractedPreferences: prefs,
    };
  }

  // 10. Dietary questions
  if (
    /\b(jain|vegetarian|vegan|eggetarian|non[\s-]?veg|dietary|suitable for|is it veg)\b/i.test(
      lower,
    ) &&
    /\?|\b(which|what|can i|do you|is|are|safe)\b/i.test(lower)
  ) {
    return {
      intent: "dietary_question",
      confidence: 0.84,
      language,
      explicitConfirmation: false,
      needsClarification: false,
      usePreferenceMemory,
      extractedPreferences: prefs,
    };
  }

  // 11. Price / budget questions
  if (
    /\b(price|cost|how much|cheapest|budget|affordable)\b/i.test(lower) &&
    (/\?|\b(what|how|which)\b/i.test(lower)) &&
    !/\b(order|recommend|suggest|find|dikhao)\b/i.test(lower)
  ) {
    return {
      intent: "price_budget_question",
      confidence: 0.84,
      language,
      explicitConfirmation: false,
      needsClarification: false,
      usePreferenceMemory,
      extractedPreferences: prefs,
    };
  }

  // 12. Menu questions
  if (/\b(menu|dishes at|what does .* serve|what do they have|items at|on the menu|menu dikhao)\b/i.test(lower)) {
    return {
      intent: "menu_question",
      confidence: 0.86,
      language,
      explicitConfirmation: false,
      needsClarification: false,
      usePreferenceMemory,
      extractedPreferences: prefs,
    };
  }

  // 13. Restaurant discovery
  if (
    /\b(restaurants?|places? to eat|cafes?|open now|open late|near me|best .* restaurant|find .* restaurant|order from)\b/i.test(
      lower,
    )
  ) {
    return {
      intent: "restaurant_discovery",
      confidence: 0.85,
      language,
      explicitConfirmation: false,
      needsClarification: false,
      usePreferenceMemory,
      extractedPreferences: prefs,
    };
  }

  // 14. Food recommendations (English + Hinglish "kuch spicy khana hai", "300 ke andar veg food dikhao", "usual order jaisa suggest karo")
  if (
    usePreferenceMemory ||
    /\b(recommend|suggest|find|craving|looking for|want|get me|i need|spicy|teekha|sweet|meetha|biryani|dosa|paneer|curry|chinese|dessert|lunch|dinner|breakfast|snack|under|cheap|sasta|dikhao|khana|chahiye)\b/i.test(
      lower,
    )
  ) {
    return {
      intent: "food_recommendation",
      confidence: 0.82,
      language,
      explicitConfirmation: false,
      needsClarification: false,
      usePreferenceMemory,
      extractedPreferences: prefs,
    };
  }

  return {
    intent: "general_question",
    confidence: 0.6,
    language,
    explicitConfirmation: false,
    needsClarification: false,
    usePreferenceMemory,
    extractedPreferences: prefs,
  };
}
