export const DATABASE_PACKAGE_VERSION = "0.10.0";
export const DATABASE_PACKAGE_PHASE = 10;

export { createPgDatabase } from "./client.js";
export { runMigrations, DEFAULT_MIGRATIONS_DIR } from "./migrate.js";
export { seedCatalog } from "./seed.js";
export type {
  AgentConversationRow,
  AgentMessageRow,
  CartItemRow,
  CartRow,
  DatabaseClient,
  DishRow,
  GroupOrderItemRow,
  GroupOrderMemberRow,
  GroupOrderRow,
  OrderConfirmationRow,
  OrderEventRow,
  OrderItemRow,
  OrderRow,
  OrderStatusDb,
  QueryExecutor,
  QueryResult,
  RestaurantRow,
  UserAddressRow,
  UserPreferenceRow,
  UserProfileRow,
  UserRow,
  UserSessionRow,
} from "./types.js";
