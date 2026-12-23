export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

/**
 * Minimal query executor shared by pg Pool, pg PoolClient, and PGlite tests.
 */
export interface QueryExecutor {
  query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<QueryResult<T>>;
  exec?(sql: string): Promise<unknown>;
}

/**
 * Database client supporting scoped transactions.
 */
export interface DatabaseClient extends QueryExecutor {
  transaction<T>(fn: (tx: QueryExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  role: "customer" | "eval" | "admin";
  is_eval: boolean;
  is_active: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface UserProfileRow {
  id: string;
  user_id: string;
  diet: "veg" | "nonveg" | "jain" | "eggetarian";
  allergens: string[];
  city: string;
  default_budget: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface UserAddressRow {
  id: string;
  user_id: string;
  label: string;
  address_line: string;
  city: string;
  postal_code: string | null;
  lat: number | null;
  lng: number | null;
  is_default: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface UserSessionRow {
  id: string;
  user_id: string;
  refresh_token_hash: string;
  access_jti: string;
  expires_at: Date | string;
  revoked_at: Date | string | null;
  replaced_by_session_id: string | null;
  user_agent: string | null;
  ip_address: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface RestaurantRow {
  id: string;
  external_id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: string | number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface DishRow {
  id: string;
  external_id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: string | number;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface CartRow {
  id: string;
  user_id: string;
  restaurant_id: string | null;
  status: "active" | "converted" | "abandoned";
  created_at: Date | string;
  updated_at: Date | string;
}

export interface CartItemRow {
  id: string;
  cart_id: string;
  dish_id: string;
  quantity: number;
  unit_price: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export type OrderStatusDb =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface OrderRow {
  id: string;
  user_id: string;
  restaurant_id: string;
  delivery_address_id: string | null;
  status: OrderStatusDb;
  subtotal: number;
  delivery_fee: number;
  tax_amount: number;
  platform_fee: number;
  total_amount: number;
  eta_minutes: number | null;
  delivery_distance_km: string | number | null;
  travel_minutes: number | null;
  prep_minutes: number | null;
  cancellation_reason: string | null;
  accepted_at: Date | string | null;
  preparing_at: Date | string | null;
  out_for_delivery_at: Date | string | null;
  delivered_at: Date | string | null;
  cancelled_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface OrderItemRow {
  id: string;
  order_id: string;
  dish_id: string;
  dish_name_snapshot: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  created_at: Date | string;
}

export interface OrderEventRow {
  id: string;
  order_id: string;
  from_status: OrderStatusDb | null;
  to_status: OrderStatusDb;
  actor_user_id: string | null;
  note: string | null;
  created_at: Date | string;
}

export interface OrderConfirmationRow {
  id: string;
  order_id: string | null;
  user_id: string;
  cart_id: string | null;
  delivery_address_id: string | null;
  token_hash: string;
  status: "pending" | "confirmed" | "expired" | "revoked";
  cart_snapshot_hash: string;
  expected_subtotal: number;
  expected_delivery_fee: number;
  expected_tax_amount: number;
  expected_platform_fee: number;
  expected_total: number;
  expected_eta_minutes: number | null;
  expected_distance_km: string | number | null;
  expected_prep_minutes: number | null;
  expected_travel_minutes: number | null;
  requires_high_value_approval: boolean;
  high_value_approved_at: Date | string | null;
  expires_at: Date | string;
  confirmed_at: Date | string | null;
  created_at: Date | string;
}

export interface AgentConversationRow {
  id: string;
  user_id: string;
  title: string | null;
  selected_restaurant_id: string | null;
  selected_restaurant_name: string | null;
  selected_restaurant_city: string | null;
  discussed_dishes: unknown;
  last_recommendations: unknown;
  active_preferences: unknown;
  pending_confirmation: unknown;
  pending_confirmation_expires_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface AgentMessageRow {
  id: string;
  conversation_id: string;
  user_id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  intent: string | null;
  tool_traces: unknown;
  metadata: unknown;
  created_at: Date | string;
}

export interface GroupOrderRow {
  id: string;
  host_user_id: string;
  invite_code: string;
  restaurant_id: string | null;
  title: string;
  status: "OPEN" | "LOCKED" | "ORDERED" | "CANCELLED";
  final_order_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface GroupOrderMemberRow {
  id: string;
  group_order_id: string;
  user_id: string;
  role: "host" | "member";
  diet_snapshot: "veg" | "nonveg" | "jain" | "eggetarian";
  allergens_snapshot: string[];
  joined_at: Date | string;
}

export interface GroupOrderItemRow {
  id: string;
  group_order_id: string;
  member_user_id: string;
  dish_id: string;
  quantity: number;
  unit_price: number;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface UserPreferenceRow {
  id: string;
  user_id: string;
  pref_key: string;
  pref_value: string;
  source: "explicit" | "order_history";
  created_at: Date | string;
  updated_at: Date | string;
}
