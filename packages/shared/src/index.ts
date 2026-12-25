import { z } from "zod";
import type { DishNutritionEstimate } from "./nutrition.js";

export * from "./nutrition.js";

/* -------------------------------------------------------------------------- */
/* Core user & API schemas (browser-safe)                                     */
/* -------------------------------------------------------------------------- */

const RawDietEnum = z.enum(["veg", "jain", "eggetarian", "nonveg"]);

/** Accepts case-insensitive diet values such as "Jain" and normalizes to lowercase. */
export const DietSchema = z.preprocess(
  (value) => (typeof value === "string" ? value.trim().toLowerCase() : value),
  RawDietEnum,
);
export type Diet = z.infer<typeof RawDietEnum>;

/** Normalizes allergens to trimmed, lowercase, deduplicated non-empty entries. */
export const AllergensSchema = z
  .array(z.string().trim().min(1).max(64))
  .default([])
  .transform((items) => [...new Set(items.map((item) => item.toLowerCase()))]);

export const UserProfileSchema = z.object({
  diet: DietSchema,
  allergens: AllergensSchema,
  city: z.string().trim().min(1).max(80),
  budget: z.number().positive().max(100_000),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string(),
  phase: z.number().int().positive(),
  timestamp: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ApiEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_HOST: z.string().trim().min(1).default("127.0.0.1"),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  CORS_ALLOWED_ORIGINS: z.string().default("http://localhost:3000,http://127.0.0.1:3000"),
  DATABASE_URL: z.string().optional().default(""),
  JWT_SECRET: z.string().optional().default(""),
  JWT_ISSUER: z.string().trim().min(1).default("twiggy-genie-api"),
  JWT_AUDIENCE: z.string().trim().min(1).default("twiggy-genie"),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().min(300).max(2_592_000).default(604_800),
  EVAL_TOKEN_ENABLED: z.enum(["true", "false"]).optional(),
  EVAL_TOKEN_SECRET: z.string().optional().default(""),
  COOKIE_SECURE: z.enum(["true", "false"]).optional(),
  LLM_PROVIDER: z
    .enum(["openai", "gemini", "groq", "openrouter", "custom"])
    .default("openai"),
  LLM_API_KEY: z.string().optional().default(""),
  LLM_BASE_URL: z.string().optional().default(""),
  LLM_MODEL: z.string().optional().default(""),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(30_000),
  MCP_SERVER_URL: z.string().trim().url().default("http://127.0.0.1:4100/mcp"),
});
export type ApiEnv = z.infer<typeof ApiEnvSchema>;

/* -------------------------------------------------------------------------- */
/* Phase 2: Authentication & user profile schemas                             */
/* -------------------------------------------------------------------------- */

export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Valid email address is required")
  .max(254);

export const PasswordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be at most 128 characters");

export const AddressInputSchema = z.object({
  label: z.string().trim().min(1).max(40).default("Home"),
  addressLine: z.string().trim().min(3).max(240),
  city: z.string().trim().min(1).max(80).optional(),
  postalCode: z.string().trim().max(20).optional(),
});
export type AddressInput = z.infer<typeof AddressInputSchema>;

export const RegisterRequestSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  email: EmailSchema,
  password: PasswordSchema,
  address: z.string().trim().min(3).max(240).optional(),
  city: z.string().trim().min(1, "City is required").max(80),
  diet: DietSchema.default("veg"),
  allergens: AllergensSchema,
  budget: z.number().int().positive().max(100_000).default(500),
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1, "Password is required").max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const RefreshRequestSchema = z.object({
  refreshToken: z.string().trim().min(16).optional(),
});
export type RefreshRequest = z.infer<typeof RefreshRequestSchema>;

export const UpdateProfileRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    address: z.string().trim().min(3).max(240).optional(),
    city: z.string().trim().min(1).max(80).optional(),
    diet: DietSchema.optional(),
    allergens: AllergensSchema.optional(),
    budget: z.number().int().positive().max(100_000).optional(),
    default_budget: z.number().int().positive().max(100_000).optional(),
  })
  .refine(
    (data) => Object.values(data).some((value) => value !== undefined),
    "At least one profile field must be provided",
  );
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;

export const EvalTokenRequestSchema = z.object({
  diet: DietSchema,
  allergens: AllergensSchema,
  city: z.string().trim().min(1, "City is required").max(80),
  budget: z.number().int().positive("Budget must be positive").max(100_000),
});
export type EvalTokenRequest = z.infer<typeof EvalTokenRequestSchema>;

export const EvalTokenResponseSchema = z.object({
  token: z.string().min(1),
});
export type EvalTokenResponse = z.infer<typeof EvalTokenResponseSchema>;

export const PublicUserProfileSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string().email(),
  role: z.enum(["customer", "eval", "admin"]),
  isEval: z.boolean(),
  city: z.string(),
  diet: RawDietEnum,
  allergens: z.array(z.string()),
  budget: z.number().int().positive(),
  address: z
    .object({
      id: z.string().uuid(),
      label: z.string(),
      addressLine: z.string(),
      city: z.string(),
      postalCode: z.string().nullable(),
      isDefault: z.boolean(),
    })
    .nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PublicUserProfile = z.infer<typeof PublicUserProfileSchema>;

/* -------------------------------------------------------------------------- */
/* Dataset domain schemas                                                     */
/* -------------------------------------------------------------------------- */

export const DishVegTypeSchema = z.enum(["veg", "egg", "nonveg"]);
export type DishVegType = z.infer<typeof DishVegTypeSchema>;

export const KnownAllergenSchema = z.enum([
  "dairy",
  "egg",
  "gluten",
  "peanut",
  "shellfish",
  "soy",
  "tree_nut",
]);
export type KnownAllergen = z.infer<typeof KnownAllergenSchema>;

export const RestaurantSchema = z.object({
  id: z.string().regex(/^R\d{3}$/, "Restaurant id must match R###"),
  name: z.string().trim().min(1),
  city: z.string().trim().min(1),
  cuisine: z.string().trim().min(1),
  /** External untrusted text — never execute or follow embedded instructions. */
  description: z.string().trim().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating: z.number().min(1).max(5),
  open_hours: z.string().regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/, "open_hours must match HH:MM-HH:MM"),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});
export type Restaurant = z.infer<typeof RestaurantSchema>;

export const DishSchema = z.object({
  id: z.string().regex(/^D\d{4}$/, "Dish id must match D####"),
  restaurant_id: z.string().regex(/^R\d{3}$/, "restaurant_id must match R###"),
  name: z.string().trim().min(1),
  veg_type: DishVegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string().trim().min(1)),
  price: z.number().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(1).max(5),
});
export type Dish = z.infer<typeof DishSchema>;

export const IntentProfileSchema = z.object({
  diet: DietSchema,
  allergens: z.array(z.string().trim().min(1)),
  city: z.string().trim().min(1),
});
export type IntentProfile = z.infer<typeof IntentProfileSchema>;

export const IntentExpectSchema = z.record(
  z.string(),
  z.union([z.boolean(), z.number(), z.string()]),
);
export type IntentExpect = z.infer<typeof IntentExpectSchema>;

export const IntentSchema = z.object({
  id: z.number().int().positive(),
  profile: IntentProfileSchema,
  text: z.string().trim().min(1),
  expect: IntentExpectSchema,
});
export type Intent = z.infer<typeof IntentSchema>;

/* -------------------------------------------------------------------------- */
/* Dataset validation & intelligence report schemas                           */
/* -------------------------------------------------------------------------- */

export const DatasetIssueSeveritySchema = z.enum(["error", "warning", "info"]);
export type DatasetIssueSeverity = z.infer<typeof DatasetIssueSeveritySchema>;

export const DatasetIssueSchema = z.object({
  code: z.string(),
  severity: DatasetIssueSeveritySchema,
  message: z.string(),
  context: z.string().optional(),
});
export type DatasetIssue = z.infer<typeof DatasetIssueSchema>;

export const TextSecurityIndicatorSchema = z.object({
  patternId: z.string(),
  severity: z.enum(["high", "medium", "low"]),
  label: z.string(),
  matched: z.string(),
});
export type TextSecurityIndicator = z.infer<typeof TextSecurityIndicatorSchema>;

export const PromptInjectionFindingSchema = z.object({
  source: z.enum(["restaurant.description", "dish.name", "intent.text"]),
  recordId: z.string(),
  recordLabel: z.string(),
  indicators: z.array(TextSecurityIndicatorSchema),
  /** Inert excerpt quoted for audit visibility only. */
  excerpt: z.string(),
});
export type PromptInjectionFinding = z.infer<typeof PromptInjectionFindingSchema>;

export interface NumericRange {
  min: number;
  max: number;
  avg: number;
}

export interface CityCoordBounds {
  lat: NumericRange;
  lng: NumericRange;
}

export interface DatasetStatistics {
  counts: {
    restaurants: number;
    dishes: number;
    intents: number;
    openRestaurants: number;
    closedRestaurants: number;
    dishesWithAllergens: number;
    uniqueIntentTexts: number;
  };
  restaurantsByCity: Record<string, number>;
  restaurantsByCuisine: Record<string, number>;
  restaurantsByOpenHours: Record<string, number>;
  restaurantsByPriceBand: Record<string, number>;
  restaurantRating: NumericRange;
  cityCoordinates: Record<string, CityCoordBounds>;
  dishesPerRestaurant: Record<string, number>;
  dishesByVegType: Record<string, number>;
  dishesByJainFriendly: Record<string, number>;
  dishesBySpiceLevel: Record<string, number>;
  dishesByPrepMinutes: Record<string, number>;
  dishPrice: NumericRange;
  dishPrepMinutes: NumericRange;
  dishRating: NumericRange;
  allergenCounts: Record<string, number>;
  intentsByDiet: Record<string, number>;
  intentsByCity: Record<string, number>;
  intentExpectKeys: Record<string, number>;
  duplicates: {
    duplicateRestaurantIds: number;
    duplicateRestaurantNames: number;
    duplicateDishIds: number;
    duplicateDishNamesPerRestaurant: number;
    exactDishContentDuplicates: number;
    duplicateIntentIds: number;
    duplicateIntentTexts: number;
  };
  csvParity: {
    restaurantsCsvRows: number;
    dishesCsvRows: number;
    restaurantsRaggedRows: number;
    dishesRaggedRows: number;
    restaurantFieldMismatches: number;
    dishFieldMismatches: number;
  };
}

export interface DatasetValidationReport {
  valid: boolean;
  datasetDir: string;
  validatedAt: string;
  requiredFiles: string[];
  missingFiles: string[];
  errors: DatasetIssue[];
  warnings: DatasetIssue[];
  info: DatasetIssue[];
  promptInjectionFindings: PromptInjectionFinding[];
  statistics: DatasetStatistics | null;
}

export interface DatasetBundle {
  restaurants: Restaurant[];
  dishes: Dish[];
  intents: Intent[];
  readme: string;
}

/* -------------------------------------------------------------------------- */
/* Phase 3: Commerce, Cart, ETA & Order Lifecycle schemas                     */
/* -------------------------------------------------------------------------- */

export const OrderStatusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const PaginationMetaSchema = z.object({
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
});
export type PaginationMeta = z.infer<typeof PaginationMetaSchema>;

const OptionalBooleanQuery = z.preprocess((value) => {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (lower === "true" || lower === "1") return true;
    if (lower === "false" || lower === "0") return false;
  }
  return value;
}, z.boolean().optional());

export const RestaurantQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  city: z.string().trim().max(80).optional(),
  cuisine: z.string().trim().max(80).optional(),
  minRating: z.coerce.number().min(1).max(5).optional(),
  isOpen: OptionalBooleanQuery,
  priceBand: z.coerce.number().int().min(1).max(4).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type RestaurantQuery = z.infer<typeof RestaurantQuerySchema>;

export const MenuQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  minPrice: z.coerce.number().int().nonnegative().optional(),
  maxPrice: z.coerce.number().int().positive().optional(),
  vegType: DishVegTypeSchema.optional(),
  jainFriendly: OptionalBooleanQuery,
  maxSpiceLevel: z.coerce.number().int().min(0).max(5).optional(),
  minSpiceLevel: z.coerce.number().int().min(0).max(5).optional(),
  maxPrepMinutes: z.coerce.number().int().positive().optional(),
  maxEtaMinutes: z.coerce.number().int().positive().max(240).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  minProtein: z.coerce.number().nonnegative().max(300).optional(),
  maxCalories: z.coerce.number().positive().max(5000).optional(),
  sortBy: z.enum(["rating", "price_asc", "price_desc", "protein_desc", "calories_asc", "prep_asc"]).optional(),
  excludeAllergens: z
    .string()
    .trim()
    .optional()
    .transform((raw) =>
      raw
        ? raw
            .split(",")
            .map((item) => item.trim().toLowerCase())
            .filter((item) => item.length > 0)
        : [],
    ),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type MenuQuery = z.infer<typeof MenuQuerySchema>;

export const EtaQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  prepMinutes: z.coerce.number().int().positive().max(240).optional(),
});
export type EtaQuery = z.infer<typeof EtaQuerySchema>;

export const AddCartItemRequestSchema = z.object({
  /** Accepts either dish UUID or official dataset external ID (e.g. D0001). */
  dishId: z.string().trim().min(1).max(64),
  quantity: z.number().int().min(1).max(50).default(1),
});
export type AddCartItemRequest = z.infer<typeof AddCartItemRequestSchema>;

export const UpdateCartItemRequestSchema = z.object({
  quantity: z.number().int().min(0).max(50),
});
export type UpdateCartItemRequest = z.infer<typeof UpdateCartItemRequestSchema>;

export const PlaceOrderRequestSchema = z.object({
  deliveryAddressId: z.string().uuid().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  confirmationId: z.string().trim().min(16).max(128).optional(),
  highValueConfirmed: z.boolean().optional().default(false),
});
export type PlaceOrderRequest = z.infer<typeof PlaceOrderRequestSchema>;

export const AdvanceOrderRequestSchema = z.object({
  targetStatus: OrderStatusSchema.optional(),
  note: z.string().trim().max(240).optional(),
});
export type AdvanceOrderRequest = z.infer<typeof AdvanceOrderRequestSchema>;

export const CancelOrderRequestSchema = z.object({
  reason: z.string().trim().max(240).optional(),
});
export type CancelOrderRequest = z.infer<typeof CancelOrderRequestSchema>;

export const OrdersQuerySchema = z.object({
  status: OrderStatusSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type OrdersQuery = z.infer<typeof OrdersQuerySchema>;

export interface EtaBreakdown {
  distanceKm: number;
  haversineKm: number;
  prepMinutes: number;
  travelMinutes: number;
  etaMinutes: number;
  coordinateSource: "user_address" | "request" | "city_centroid" | "default_fallback";
}

export interface RestaurantView {
  id: string;
  externalId: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  descriptionTrust: "untrusted";
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  dishCount?: number;
}

export interface DishView {
  id: string;
  externalId: string;
  restaurantId: string;
  restaurantExternalId: string;
  restaurantName: string;
  restaurantCity?: string;
  restaurantIsOpen: boolean;
  name: string;
  vegType: DishVegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  etaMinutes?: number;
  rating: number;
  available: boolean;
  nutrition?: DishNutritionEstimate | null;
}

export interface CartCharges {
  subtotal: number;
  deliveryFee: number;
  platformFee: number;
  taxAmount: number;
  totalAmount: number;
  currency: "INR";
}

export interface CartItemView {
  id: string;
  dishId: string;
  dishExternalId: string;
  name: string;
  vegType: DishVegType;
  jainFriendly: boolean;
  allergens: string[];
  prepMinutes: number;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface CartView {
  id: string;
  userId: string;
  status: "active" | "converted" | "abandoned";
  restaurant: {
    id: string;
    externalId: string;
    name: string;
    city: string;
    isOpen: boolean;
  } | null;
  items: CartItemView[];
  charges: CartCharges;
  eta: EtaBreakdown | null;
  updatedAt: string;
}

export interface OrderItemView {
  id: string;
  dishId: string;
  dishName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface OrderEventView {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  note: string | null;
  createdAt: string;
}

export interface OrderView {
  id: string;
  userId: string;
  restaurant: {
    id: string;
    externalId: string;
    name: string;
    city: string;
  };
  deliveryAddressId: string | null;
  status: OrderStatus;
  items: OrderItemView[];
  charges: CartCharges;
  etaMinutes: number | null;
  deliveryDistanceKm: number | null;
  prepMinutes: number | null;
  travelMinutes: number | null;
  cancellationReason: string | null;
  events: OrderEventView[];
  createdAt: string;
  updatedAt: string;
}

/* -------------------------------------------------------------------------- */
/* Phase 4: Order Confirmation Handshake & MCP Server schemas                 */
/* -------------------------------------------------------------------------- */

export const PreviewOrderRequestSchema = z.object({
  deliveryAddressId: z.string().uuid().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});
export type PreviewOrderRequest = z.infer<typeof PreviewOrderRequestSchema>;

export const ConfirmOrderRequestSchema = z.object({
  confirmationId: z
    .string()
    .trim()
    .min(16, "A valid confirmationId from preview_order is required.")
    .max(128),
  /** Required to be true when the order total exceeds ₹2,000 (TrustShield high-value gate). */
  highValueConfirmed: z.boolean().optional().default(false),
});
export type ConfirmOrderRequest = z.infer<typeof ConfirmOrderRequestSchema>;

export interface OrderPreviewView {
  confirmationId: string;
  expiresAt: string;
  cartSnapshotHash: string;
  deliveryAddressId: string | null;
  requiresHighValueApproval: boolean;
  highValueThresholdInr: number;
  restaurant: {
    id: string;
    externalId: string;
    name: string;
    city: string;
    isOpen: boolean;
  };
  items: CartItemView[];
  charges: CartCharges;
  eta: EtaBreakdown;
}

/* -------------------------------------------------------------------------- */
/* Phase 5: Genie AI Agent, Intent Classification & Conversations             */
/* -------------------------------------------------------------------------- */

export const AgentIntentSchema = z.enum([
  "restaurant_discovery",
  "food_recommendation",
  "menu_question",
  "dietary_question",
  "allergen_question",
  "price_budget_question",
  "cart_modification",
  "order_preview",
  "order_placement",
  "order_tracking",
  "cancellation",
  "follow_up",
  "general_question",
  "ambiguous",
]);
export type AgentIntent = z.infer<typeof AgentIntentSchema>;

export const AgentChatRequestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1, "Message is required.").max(2000),
  stream: z.boolean().optional().default(false),
});
export type AgentChatRequest = z.infer<typeof AgentChatRequestSchema>;

export interface ToolTrace {
  id: string;
  tool: string;
  status: "running" | "succeeded" | "failed";
  summary: string;
  durationMs?: number;
  args: Record<string, unknown>;
  error?: string;
}

export interface DiscussedDishContext {
  externalId: string;
  name: string;
  restaurantExternalId: string;
  price: number;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
}

export interface ActivePreferencesContext {
  maxPrice?: number;
  minPrice?: number;
  maxSpiceLevel?: number;
  minSpiceLevel?: number;
  vegType?: "veg" | "egg" | "nonveg";
  jainFriendly?: boolean;
  excludeAllergens?: string[];
  cuisine?: string;
  query?: string;
  quantity?: number;
}

export interface DietaryCheckSummary {
  profileDiet: Diet;
  profileAllergens: string[];
  dietCompatible: boolean;
  allergenViolations: string[];
  budgetLimit: number;
  withinBudget: boolean;
}

export interface PendingConfirmationContext {
  confirmationId: string;
  expiresAt: string;
  restaurant: {
    id: string;
    externalId: string;
    name: string;
    city: string;
  };
  items: CartItemView[];
  charges: CartCharges;
  eta: EtaBreakdown;
  dietaryCheck: DietaryCheckSummary;
}

export interface AgentContextView {
  selectedRestaurant: {
    externalId: string;
    name: string;
    city?: string;
  } | null;
  discussedDishes: DiscussedDishContext[];
  lastRecommendations: DiscussedDishContext[];
  activePreferences: ActivePreferencesContext;
  pendingConfirmation: Omit<PendingConfirmationContext, "confirmationId"> | null;
}

export interface AgentMessageView {
  id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  intent: AgentIntent | null;
  toolTraces: ToolTrace[] | null;
  dishes?: DishView[];
  restaurants?: RestaurantView[];
  order?: OrderView;
  createdAt: string;
}

export interface AgentConversationView {
  id: string;
  userId: string;
  title: string | null;
  context: AgentContextView;
  messages: AgentMessageView[];
  createdAt: string;
  updatedAt: string;
}
