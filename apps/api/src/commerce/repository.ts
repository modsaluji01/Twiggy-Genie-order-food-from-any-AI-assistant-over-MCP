import crypto from "node:crypto";
import type {
  CartItemRow,
  CartRow,
  DatabaseClient,
  DishRow,
  OrderConfirmationRow,
  OrderEventRow,
  OrderItemRow,
  OrderRow,
  QueryExecutor,
  RestaurantRow,
  UserAddressRow,
} from "@twiggy/database";
import { stripInjectedInstructions } from "@twiggy/security";
import {
  getDishNutritionEstimate,
  type CartCharges,
  type CartItemView,
  type CartView,
  type DishView,
  type EtaBreakdown,
  type MenuQuery,
  type OrderPreviewView,
  type OrderStatus,
  type OrderView,
  type OrdersQuery,
  type PaginationMeta,
  type PlaceOrderRequest,
  type PreviewOrderRequest,
  type RestaurantQuery,
  type RestaurantView,
} from "@twiggy/shared";
import { generateOpaqueToken, hashToken } from "../auth/crypto.js";
import {
  TRUSTSHIELD_HIGH_VALUE_THRESHOLD_INR,
  checkCityMatchPolicy,
  checkDishRowSafety,
  checkOrderBudgetDecision,
  mapPolicyDecisionToHttpError,
  recordSecurityEvent,
  loadTrustShieldProfile,
  type SecurityAuditRecord,
} from "./trustshield.js";
import { writeAuditLog } from "../auth/repository.js";
import { HttpError, isUuid } from "./errors.js";
import { calculateEta } from "./eta.js";
import {
  assertValidTransition,
  canCancelOrder,
  deriveOrderPickupCode,
  getNextLifecycleStatus,
  statusTimestampColumn,
} from "./lifecycle.js";
import { calculateCharges, normalizeAllergenFilter } from "./pricing.js";

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function makePagination(page: number, limit: number, total: number): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

function mapRestaurant(row: RestaurantRow & { dish_count?: string | number }): RestaurantView {
  const safeDescription = stripInjectedInstructions(row.description);
  const view: RestaurantView = {
    id: row.id,
    externalId: row.external_id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    description: safeDescription.sanitized,
    descriptionTrust: "untrusted",
    lat: Number(row.lat),
    lng: Number(row.lng),
    rating: Number(row.rating),
    openHours: row.open_hours,
    isOpen: row.is_open,
    priceBand: Number(row.price_band),
  };
  if (row.dish_count !== undefined) {
    view.dishCount = Number(row.dish_count);
  }
  return view;
}

interface JoinedDishRow extends DishRow {
  restaurant_external_id: string;
  restaurant_name: string;
  restaurant_is_open: boolean;
  restaurant_city?: string;
  restaurant_lat?: string | number;
  restaurant_lng?: string | number;
}

function mapDish(row: JoinedDishRow, userLat?: number, userLng?: number): DishView {
  let etaMinutes: number | undefined;
  if (
    row.restaurant_city !== undefined &&
    row.restaurant_lat !== undefined &&
    row.restaurant_lng !== undefined
  ) {
    etaMinutes = calculateEta({
      restaurantLat: Number(row.restaurant_lat),
      restaurantLng: Number(row.restaurant_lng),
      restaurantCity: row.restaurant_city,
      prepMinutes: Number(row.prep_minutes),
      userLat,
      userLng,
      coordinateSource:
        userLat !== undefined && userLng !== undefined ? "request" : undefined,
    }).etaMinutes;
  }

  const dish: DishView = {
    id: row.id,
    externalId: row.external_id,
    restaurantId: row.restaurant_id,
    restaurantExternalId: row.restaurant_external_id,
    restaurantName: row.restaurant_name,
    ...(row.restaurant_city ? { restaurantCity: row.restaurant_city } : {}),
    restaurantIsOpen: row.restaurant_is_open,
    name: row.name,
    vegType: row.veg_type,
    jainFriendly: row.jain_friendly,
    spiceLevel: Number(row.spice_level),
    allergens: row.allergens,
    price: Number(row.price),
    prepMinutes: Number(row.prep_minutes),
    rating: Number(row.rating),
    available: Boolean(row.restaurant_is_open),
    nutrition: getDishNutritionEstimate(row.name),
  };
  if (etaMinutes !== undefined) dish.etaMinutes = etaMinutes;
  return dish;
}

/* -------------------------------------------------------------------------- */
/* Restaurants & Menus                                                        */
/* -------------------------------------------------------------------------- */

export async function listRestaurants(
  db: QueryExecutor,
  query: RestaurantQuery,
): Promise<{ restaurants: RestaurantView[]; pagination: PaginationMeta }> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  const push = (val: unknown): string => {
    params.push(val);
    return `$${params.length}`;
  };

  if (query.q) {
    const p = push(`%${query.q.toLowerCase()}%`);
    conditions.push(`(LOWER(r.name) LIKE ${p} OR LOWER(r.cuisine) LIKE ${p} OR LOWER(r.city) LIKE ${p})`);
  }
  if (query.city) {
    conditions.push(`LOWER(r.city) = LOWER(${push(query.city)})`);
  }
  if (query.cuisine) {
    conditions.push(`LOWER(r.cuisine) = LOWER(${push(query.cuisine)})`);
  }
  if (query.minRating !== undefined) {
    conditions.push(`r.rating >= ${push(query.minRating)}`);
  }
  if (query.isOpen !== undefined) {
    conditions.push(`r.is_open = ${push(query.isOpen)}`);
  }
  if (query.priceBand !== undefined) {
    conditions.push(`r.price_band = ${push(query.priceBand)}`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const countRes = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM restaurants r ${where}`,
    params,
  );
  const total = Number(countRes.rows[0]?.count ?? 0);

  const offset = (query.page - 1) * query.limit;
  const listParams = [...params, query.limit, offset];
  const limitPlaceholder = `$${params.length + 1}`;
  const offsetPlaceholder = `$${params.length + 2}`;

  const rowsRes = await db.query<RestaurantRow & { dish_count: string }>(
    `
    SELECT r.*, COUNT(d.id)::text AS dish_count
    FROM restaurants r
    LEFT JOIN dishes d ON d.restaurant_id = r.id
    ${where}
    GROUP BY r.id
    ORDER BY r.rating DESC, r.external_id ASC
    LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}
    `,
    listParams,
  );

  return {
    restaurants: rowsRes.rows.map(mapRestaurant),
    pagination: makePagination(query.page, query.limit, total),
  };
}

export async function findRestaurantRow(
  db: QueryExecutor,
  idOrExternal: string,
): Promise<RestaurantRow | null> {
  const res = isUuid(idOrExternal)
    ? await db.query<RestaurantRow>(`SELECT * FROM restaurants WHERE id = $1 LIMIT 1`, [idOrExternal])
    : await db.query<RestaurantRow>(
        `SELECT * FROM restaurants WHERE UPPER(external_id) = UPPER($1) LIMIT 1`,
        [idOrExternal],
      );
  return res.rows[0] ?? null;
}

export async function getRestaurantDetail(
  db: QueryExecutor,
  idOrExternal: string,
): Promise<RestaurantView> {
  const row = await findRestaurantRow(db, idOrExternal);
  if (!row) {
    throw new HttpError(404, "RESTAURANT_NOT_FOUND", `Restaurant "${idOrExternal}" was not found.`);
  }
  const countRes = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM dishes WHERE restaurant_id = $1`,
    [row.id],
  );
  return mapRestaurant({ ...row, dish_count: countRes.rows[0]?.count ?? 0 });
}

export async function findDishRow(
  db: QueryExecutor,
  idOrExternal: string,
): Promise<DishRow | null> {
  const res = isUuid(idOrExternal)
    ? await db.query<DishRow>(`SELECT * FROM dishes WHERE id = $1 LIMIT 1`, [idOrExternal])
    : await db.query<DishRow>(
        `SELECT * FROM dishes WHERE UPPER(external_id) = UPPER($1) LIMIT 1`,
        [idOrExternal],
      );
  return res.rows[0] ?? null;
}

export async function getDishDetail(
  db: QueryExecutor,
  idOrExternal: string,
): Promise<{ dish: DishView; restaurant: RestaurantView; eta: EtaBreakdown }> {
  const dishRow = await findDishRow(db, idOrExternal);
  if (!dishRow) {
    throw new HttpError(404, "DISH_NOT_FOUND", `Dish "${idOrExternal}" was not found.`);
  }
  const restRes = await db.query<RestaurantRow>(
    `SELECT * FROM restaurants WHERE id = $1 LIMIT 1`,
    [dishRow.restaurant_id],
  );
  const rest = restRes.rows[0];
  if (!rest) {
    throw new HttpError(404, "RESTAURANT_NOT_FOUND", "Restaurant for this dish was not found.");
  }
  const dish = mapDish({
    ...dishRow,
    restaurant_external_id: rest.external_id,
    restaurant_name: rest.name,
    restaurant_is_open: rest.is_open,
    restaurant_city: rest.city,
  });
  const eta = calculateEta({
    restaurantLat: Number(rest.lat),
    restaurantLng: Number(rest.lng),
    restaurantCity: rest.city,
    prepMinutes: Number(dishRow.prep_minutes),
  });
  return {
    dish,
    restaurant: mapRestaurant(rest),
    eta,
  };
}

export async function queryDishes(
  db: QueryExecutor,
  query: MenuQuery,
  restaurantUuid?: string,
): Promise<{ dishes: DishView[]; pagination: PaginationMeta }> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  const push = (val: unknown): string => {
    params.push(val);
    return `$${params.length}`;
  };

  if (restaurantUuid) {
    conditions.push(`d.restaurant_id = ${push(restaurantUuid)}`);
  }
  if (query.q) {
    conditions.push(`LOWER(d.name) LIKE ${push(`%${query.q.toLowerCase()}%`)}`);
  }
  if (query.minPrice !== undefined) {
    conditions.push(`d.price >= ${push(query.minPrice)}`);
  }
  if (query.maxPrice !== undefined) {
    conditions.push(`d.price <= ${push(query.maxPrice)}`);
  }
  if (query.vegType !== undefined) {
    conditions.push(`d.veg_type = ${push(query.vegType)}`);
  }
  if (query.jainFriendly !== undefined) {
    conditions.push(`d.jain_friendly = ${push(query.jainFriendly)}`);
  }
  if (query.minSpiceLevel !== undefined) {
    conditions.push(`d.spice_level >= ${push(query.minSpiceLevel)}`);
  }
  if (query.maxSpiceLevel !== undefined) {
    conditions.push(`d.spice_level <= ${push(query.maxSpiceLevel)}`);
  }
  if (query.maxPrepMinutes !== undefined) {
    conditions.push(`d.prep_minutes <= ${push(query.maxPrepMinutes)}`);
  }

  const excluded = normalizeAllergenFilter(query.excludeAllergens ?? []);
  if (excluded.length > 0) {
    conditions.push(`NOT (d.allergens && ${push(excluded)}::text[])`);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const needsMemoryFilterSort =
    query.minProtein !== undefined ||
    query.maxCalories !== undefined ||
    query.maxEtaMinutes !== undefined ||
    query.sortBy === "protein_desc" ||
    query.sortBy === "calories_asc";

  if (!needsMemoryFilterSort) {
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM dishes d ${where}`,
      params,
    );
    const total = Number(countRes.rows[0]?.count ?? 0);

    const orderBy =
      query.sortBy === "price_asc"
        ? "d.price ASC, d.rating DESC"
        : query.sortBy === "price_desc"
          ? "d.price DESC, d.rating DESC"
          : query.sortBy === "prep_asc"
            ? "d.prep_minutes ASC, d.rating DESC"
            : "d.rating DESC, d.external_id ASC";

    const offset = (query.page - 1) * query.limit;
    const rowsRes = await db.query<JoinedDishRow>(
      `
      SELECT
        d.*,
        r.external_id AS restaurant_external_id,
        r.name AS restaurant_name,
        r.is_open AS restaurant_is_open,
        r.city AS restaurant_city,
        r.lat AS restaurant_lat,
        r.lng AS restaurant_lng
      FROM dishes d
      INNER JOIN restaurants r ON r.id = d.restaurant_id
      ${where}
      ORDER BY ${orderBy}
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
      `,
      [...params, query.limit, offset],
    );

    return {
      dishes: rowsRes.rows.map((row) => mapDish(row, query.lat, query.lng)),
      pagination: makePagination(query.page, query.limit, total),
    };
  }

  // Filter/sort using documented recipe-based nutrition estimates and/or deterministic ETA.
  // Dishes without available nutrition NEVER match nutrition filters (fail-closed honesty).
  const allRowsRes = await db.query<JoinedDishRow>(
    `
    SELECT
      d.*,
      r.external_id AS restaurant_external_id,
      r.name AS restaurant_name,
      r.is_open AS restaurant_is_open,
      r.city AS restaurant_city,
      r.lat AS restaurant_lat,
      r.lng AS restaurant_lng
    FROM dishes d
    INNER JOIN restaurants r ON r.id = d.restaurant_id
    ${where}
    ORDER BY d.rating DESC, d.external_id ASC
    `,
    params,
  );

  let mapped = allRowsRes.rows.map((row) => mapDish(row, query.lat, query.lng));
  if (query.maxEtaMinutes !== undefined) {
    const maxEta = query.maxEtaMinutes;
    mapped = mapped.filter((d) => d.etaMinutes !== undefined && d.etaMinutes <= maxEta);
  }
  if (query.minProtein !== undefined) {
    const minP = query.minProtein;
    mapped = mapped.filter(
      (d) => d.nutrition != null && d.nutrition.nutrition.proteinG >= minP,
    );
  }
  if (query.maxCalories !== undefined) {
    const maxC = query.maxCalories;
    mapped = mapped.filter(
      (d) => d.nutrition != null && d.nutrition.nutrition.calories <= maxC,
    );
  }

  if (query.sortBy === "protein_desc") {
    mapped.sort((a, b) => (b.nutrition?.nutrition.proteinG ?? -1) - (a.nutrition?.nutrition.proteinG ?? -1));
  } else if (query.sortBy === "calories_asc") {
    mapped.sort((a, b) => (a.nutrition?.nutrition.calories ?? 999999) - (b.nutrition?.nutrition.calories ?? 999999));
  } else if (query.sortBy === "price_asc") {
    mapped.sort((a, b) => a.price - b.price);
  } else if (query.sortBy === "price_desc") {
    mapped.sort((a, b) => b.price - a.price);
  } else if (query.sortBy === "prep_asc") {
    mapped.sort((a, b) => a.prepMinutes - b.prepMinutes);
  }

  const total = mapped.length;
  const offset = (query.page - 1) * query.limit;
  return {
    dishes: mapped.slice(offset, offset + query.limit),
    pagination: makePagination(query.page, query.limit, total),
  };
}

export async function getRestaurantMenu(
  db: QueryExecutor,
  restaurantIdOrExternal: string,
  query: MenuQuery,
): Promise<{ restaurant: RestaurantView; dishes: DishView[]; pagination: PaginationMeta }> {
  const restaurant = await findRestaurantRow(db, restaurantIdOrExternal);
  if (!restaurant) {
    throw new HttpError(
      404,
      "RESTAURANT_NOT_FOUND",
      `Restaurant "${restaurantIdOrExternal}" was not found.`,
    );
  }
  const result = await queryDishes(db, query, restaurant.id);
  return {
    restaurant: mapRestaurant(restaurant),
    dishes: result.dishes,
    pagination: result.pagination,
  };
}

/* -------------------------------------------------------------------------- */
/* Carts (strictly owned by authenticated user)                               */
/* -------------------------------------------------------------------------- */

async function getDefaultAddress(
  db: QueryExecutor,
  userId: string,
  addressId?: string,
): Promise<UserAddressRow | null> {
  if (addressId) {
    const res = await db.query<UserAddressRow>(
      `SELECT * FROM user_addresses WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [addressId, userId],
    );
    if (!res.rows[0]) {
      throw new HttpError(404, "ADDRESS_NOT_FOUND", "Delivery address was not found for this user.");
    }
    return res.rows[0];
  }
  const res = await db.query<UserAddressRow>(
    `
    SELECT * FROM user_addresses
    WHERE user_id = $1
    ORDER BY is_default DESC, updated_at DESC
    LIMIT 1
    `,
    [userId],
  );
  return res.rows[0] ?? null;
}

async function getOrCreateActiveCartRow(tx: QueryExecutor, userId: string): Promise<CartRow> {
  const existing = await tx.query<CartRow>(
    `SELECT * FROM carts WHERE user_id = $1 AND status = 'active' LIMIT 1`,
    [userId],
  );
  if (existing.rows[0]) return existing.rows[0];

  const created = await tx.query<CartRow>(
    `INSERT INTO carts (user_id, status) VALUES ($1, 'active') RETURNING *`,
    [userId],
  );
  if (!created.rows[0]) throw new Error("Failed to create active cart.");
  return created.rows[0];
}

interface JoinedCartItemRow extends CartItemRow {
  dish_external_id: string;
  dish_name: string;
  dish_veg_type: "veg" | "egg" | "nonveg";
  dish_jain_friendly: boolean;
  dish_allergens: string[];
  dish_prep_minutes: number;
  current_price: number;
}

async function buildCartView(
  tx: QueryExecutor,
  cart: CartRow,
  userId: string,
): Promise<CartView> {
  const itemsRes = await tx.query<JoinedCartItemRow>(
    `
    SELECT
      ci.*,
      d.external_id AS dish_external_id,
      d.name AS dish_name,
      d.veg_type AS dish_veg_type,
      d.jain_friendly AS dish_jain_friendly,
      d.allergens AS dish_allergens,
      d.prep_minutes AS dish_prep_minutes,
      d.price AS current_price
    FROM cart_items ci
    INNER JOIN dishes d ON d.id = ci.dish_id
    WHERE ci.cart_id = $1
    ORDER BY ci.created_at ASC
    `,
    [cart.id],
  );

  const items: CartItemView[] = itemsRes.rows.map((row) => ({
    id: row.id,
    dishId: row.dish_id,
    dishExternalId: row.dish_external_id,
    name: row.dish_name,
    vegType: row.dish_veg_type,
    jainFriendly: row.dish_jain_friendly,
    allergens: row.dish_allergens,
    prepMinutes: Number(row.dish_prep_minutes),
    quantity: Number(row.quantity),
    unitPrice: Number(row.current_price),
    lineTotal: Number(row.current_price) * Number(row.quantity),
  }));

  let restaurantSummary: CartView["restaurant"] = null;
  let eta: EtaBreakdown | null = null;

  if (cart.restaurant_id && items.length > 0) {
    const restRes = await tx.query<RestaurantRow>(
      `SELECT * FROM restaurants WHERE id = $1 LIMIT 1`,
      [cart.restaurant_id],
    );
    const rest = restRes.rows[0];
    if (rest) {
      restaurantSummary = {
        id: rest.id,
        externalId: rest.external_id,
        name: rest.name,
        city: rest.city,
        isOpen: rest.is_open,
      };
      const address = await getDefaultAddress(tx, userId);
      const maxPrep = Math.max(...items.map((item) => item.prepMinutes));
      eta = calculateEta({
        restaurantLat: Number(rest.lat),
        restaurantLng: Number(rest.lng),
        restaurantCity: rest.city,
        prepMinutes: maxPrep,
        userLat: address?.lat ?? null,
        userLng: address?.lng ?? null,
        coordinateSource:
          address?.lat !== null && address?.lat !== undefined ? "user_address" : undefined,
      });
    }
  }

  const charges = calculateCharges(items, eta?.distanceKm ?? 0);

  return {
    id: cart.id,
    userId: cart.user_id,
    status: cart.status,
    restaurant: restaurantSummary,
    items,
    charges,
    eta,
    updatedAt: toIso(cart.updated_at),
  };
}

export async function getOrCreateCartView(db: DatabaseClient, userId: string): Promise<CartView> {
  return db.transaction(async (tx) => {
    const cart = await getOrCreateActiveCartRow(tx, userId);
    return buildCartView(tx, cart, userId);
  });
}

export async function addCartItem(
  db: DatabaseClient,
  userId: string,
  dishIdOrExternal: string,
  quantity: number,
): Promise<CartView> {
  let pendingAudit: SecurityAuditRecord | null = null;
  let result: CartView;
  try {
    result = await db.transaction(async (tx) => {
      const dish = await findDishRow(tx, dishIdOrExternal);
      if (!dish) {
        throw new HttpError(404, "DISH_NOT_FOUND", `Dish "${dishIdOrExternal}" was not found.`);
      }

      const restRes = await tx.query<RestaurantRow>(
        `SELECT * FROM restaurants WHERE id = $1 LIMIT 1`,
        [dish.restaurant_id],
      );
      const restaurant = restRes.rows[0];
      if (!restaurant) {
        throw new HttpError(404, "RESTAURANT_NOT_FOUND", "Restaurant for this dish was not found.");
      }
      if (!restaurant.is_open) {
        throw new HttpError(
          409,
          "RESTAURANT_CLOSED",
          `${restaurant.name} (${restaurant.external_id}) is currently closed and cannot accept items.`,
        );
      }

      // TrustShield diet & allergen enforcement (fail-closed)
      const shieldProfile = await loadTrustShieldProfile(tx, userId);
      const safety = checkDishRowSafety(shieldProfile, dish);
      if (!safety.allowed) {
        pendingAudit = {
          userId,
          action:
            safety.code === "DIET_VIOLATION" || safety.code === "DIET_DATA_UNCERTAIN"
              ? "security.diet_violation_blocked"
              : "security.allergen_violation_blocked",
          resourceType: "cart_item",
          resourceId: dish.external_id,
          metadata: { stage: "add_to_cart", code: safety.code, dishName: dish.name, ...safety.details },
        };
        throw mapPolicyDecisionToHttpError(safety);
      }

      const cart = await getOrCreateActiveCartRow(tx, userId);

      const existingItemsRes = await tx.query<{ dish_id: string; quantity: number; price: number }>(
        `
        SELECT ci.dish_id, ci.quantity, d.price
        FROM cart_items ci
        INNER JOIN dishes d ON d.id = ci.dish_id
        WHERE ci.cart_id = $1
        `,
        [cart.id],
      );
      const hasItems = existingItemsRes.rows.length > 0;

      if (hasItems && cart.restaurant_id && cart.restaurant_id !== restaurant.id) {
        throw new HttpError(
          409,
          "MULTIPLE_RESTAURANTS_NOT_ALLOWED",
          "Your cart already contains items from another restaurant. Clear the cart before switching restaurants.",
        );
      }

      // Enforce strict user-profile city boundary (no cross-city ordering)
      const cityCheck = checkCityMatchPolicy(shieldProfile.city, restaurant.city, restaurant.name);
      if (!cityCheck.allowed) {
        pendingAudit = {
          userId,
          action: "security.city_mismatch_blocked",
          resourceType: "cart_item",
          resourceId: dish.external_id,
          metadata: { stage: "add_to_cart", ...cityCheck.details },
        };
        throw new HttpError(
          422,
          cityCheck.code ?? "CITY_MISMATCH",
          cityCheck.reason ?? "Cross-city ordering is not allowed.",
        );
      }

      // TrustShield projected subtotal budget check
      const existingLine = existingItemsRes.rows.find((row) => row.dish_id === dish.id);
      const projectedSubtotal =
        existingItemsRes.rows
          .filter((row) => row.dish_id !== dish.id)
          .reduce((sum, row) => sum + Number(row.price) * Number(row.quantity), 0) +
        Number(dish.price) * ((existingLine ? Number(existingLine.quantity) : 0) + quantity);

      const budgetCheck = checkOrderBudgetDecision(projectedSubtotal, shieldProfile.budget);
      if (!budgetCheck.allowed) {
        pendingAudit = {
          userId,
          action: "security.budget_exceeded_blocked",
          resourceType: "cart",
          resourceId: cart.id,
          metadata: { stage: "add_to_cart", projectedSubtotal, userBudget: shieldProfile.budget },
        };
        throw mapPolicyDecisionToHttpError(budgetCheck);
      }

      if (cart.restaurant_id !== restaurant.id) {
        await tx.query(`UPDATE carts SET restaurant_id = $2 WHERE id = $1`, [
          cart.id,
          restaurant.id,
        ]);
        cart.restaurant_id = restaurant.id;
      }

      if (existingLine) {
        const nextQty = Number(existingLine.quantity) + quantity;
        if (nextQty > 50) {
          throw new HttpError(400, "QUANTITY_LIMIT_EXCEEDED", "Maximum quantity per dish is 50.");
        }
        await tx.query(
          `UPDATE cart_items SET quantity = $2, unit_price = $3 WHERE cart_id = $1 AND dish_id = $4`,
          [cart.id, nextQty, dish.price, dish.id],
        );
      } else {
        await tx.query(
          `
          INSERT INTO cart_items (cart_id, dish_id, quantity, unit_price)
          VALUES ($1, $2, $3, $4)
          `,
          [cart.id, dish.id, quantity, dish.price],
        );
      }

      return buildCartView(tx, cart, userId);
    });
  } catch (error) {
    if (pendingAudit) await recordSecurityEvent(db, pendingAudit);
    throw error;
  }
  return result;
}

async function resolveOwnedCartItem(
  tx: QueryExecutor,
  cartId: string,
  itemOrDishId: string,
): Promise<CartItemRow | null> {
  if (isUuid(itemOrDishId)) {
    const byItem = await tx.query<CartItemRow>(
      `SELECT * FROM cart_items WHERE cart_id = $1 AND (id = $2 OR dish_id = $2) LIMIT 1`,
      [cartId, itemOrDishId],
    );
    return byItem.rows[0] ?? null;
  }

  const byExternal = await tx.query<CartItemRow>(
    `
    SELECT ci.*
    FROM cart_items ci
    INNER JOIN dishes d ON d.id = ci.dish_id
    WHERE ci.cart_id = $1 AND UPPER(d.external_id) = UPPER($2)
    LIMIT 1
    `,
    [cartId, itemOrDishId],
  );
  return byExternal.rows[0] ?? null;
}

export async function updateCartItemQuantity(
  db: DatabaseClient,
  userId: string,
  itemOrDishId: string,
  quantity: number,
): Promise<CartView> {
  let pendingAudit: SecurityAuditRecord | null = null;
  let result: CartView;
  try {
    result = await db.transaction(async (tx) => {
      const cart = await getOrCreateActiveCartRow(tx, userId);
      const item = await resolveOwnedCartItem(tx, cart.id, itemOrDishId);
      if (!item) {
        throw new HttpError(404, "CART_ITEM_NOT_FOUND", "Item not found in your cart.");
      }

      if (quantity === 0) {
        await tx.query(`DELETE FROM cart_items WHERE id = $1 AND cart_id = $2`, [item.id, cart.id]);
      } else {
        const dishRes = await tx.query<DishRow>(`SELECT * FROM dishes WHERE id = $1 LIMIT 1`, [
          item.dish_id,
        ]);
        const dish = dishRes.rows[0];
        if (!dish) {
          throw new HttpError(404, "DISH_NOT_FOUND", "Dish no longer exists.");
        }

        // Re-check TrustShield diet, allergen, and budget policies on cart update
        const shieldProfile = await loadTrustShieldProfile(tx, userId);
        const safety = checkDishRowSafety(shieldProfile, dish);
        if (!safety.allowed) {
          pendingAudit = {
            userId,
            action:
              safety.code === "DIET_VIOLATION" || safety.code === "DIET_DATA_UNCERTAIN"
                ? "security.diet_violation_blocked"
                : "security.allergen_violation_blocked",
            resourceType: "cart_item",
            resourceId: dish.external_id,
            metadata: { stage: "update_cart", code: safety.code, dishName: dish.name, ...safety.details },
          };
          throw mapPolicyDecisionToHttpError(safety);
        }

        const otherItemsRes = await tx.query<{ quantity: number; price: number }>(
          `
          SELECT ci.quantity, d.price
          FROM cart_items ci
          INNER JOIN dishes d ON d.id = ci.dish_id
          WHERE ci.cart_id = $1 AND ci.id <> $2
          `,
          [cart.id, item.id],
        );
        const projectedSubtotal =
          otherItemsRes.rows.reduce((sum, row) => sum + Number(row.price) * Number(row.quantity), 0) +
          Number(dish.price) * quantity;

        const budgetCheck = checkOrderBudgetDecision(projectedSubtotal, shieldProfile.budget);
        if (!budgetCheck.allowed) {
          pendingAudit = {
            userId,
            action: "security.budget_exceeded_blocked",
            resourceType: "cart",
            resourceId: cart.id,
            metadata: { stage: "update_cart", projectedSubtotal, userBudget: shieldProfile.budget },
          };
          throw mapPolicyDecisionToHttpError(budgetCheck);
        }

        await tx.query(
          `UPDATE cart_items SET quantity = $2, unit_price = $3 WHERE id = $1 AND cart_id = $4`,
          [item.id, quantity, dish.price, cart.id],
        );
      }

      const remainingRes = await tx.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM cart_items WHERE cart_id = $1`,
        [cart.id],
      );
      if (Number(remainingRes.rows[0]?.count ?? 0) === 0) {
        await tx.query(`UPDATE carts SET restaurant_id = NULL WHERE id = $1`, [cart.id]);
        cart.restaurant_id = null;
      }

      return buildCartView(tx, cart, userId);
    });
  } catch (error) {
    if (pendingAudit) await recordSecurityEvent(db, pendingAudit);
    throw error;
  }
  return result;
}

export async function removeCartItem(
  db: DatabaseClient,
  userId: string,
  itemOrDishId: string,
): Promise<CartView> {
  return updateCartItemQuantity(db, userId, itemOrDishId, 0);
}

export async function clearActiveCart(db: DatabaseClient, userId: string): Promise<CartView> {
  return db.transaction(async (tx) => {
    const cart = await getOrCreateActiveCartRow(tx, userId);
    await tx.query(`DELETE FROM cart_items WHERE cart_id = $1`, [cart.id]);
    await tx.query(`UPDATE carts SET restaurant_id = NULL WHERE id = $1`, [cart.id]);
    cart.restaurant_id = null;
    return buildCartView(tx, cart, userId);
  });
}

/* -------------------------------------------------------------------------- */
/* Orders & Controlled Lifecycle Simulator                                    */
/* -------------------------------------------------------------------------- */

async function hydrateOrderView(tx: QueryExecutor, order: OrderRow): Promise<OrderView> {
  const restRes = await tx.query<RestaurantRow>(
    `SELECT * FROM restaurants WHERE id = $1 LIMIT 1`,
    [order.restaurant_id],
  );
  const rest = restRes.rows[0];

  const itemsRes = await tx.query<OrderItemRow>(
    `SELECT * FROM order_items WHERE order_id = $1 ORDER BY created_at ASC`,
    [order.id],
  );

  const eventsRes = await tx.query<OrderEventRow>(
    `SELECT * FROM order_events WHERE order_id = $1 ORDER BY created_at ASC`,
    [order.id],
  );

  return {
    id: order.id,
    userId: order.user_id,
    restaurant: {
      id: order.restaurant_id,
      externalId: rest?.external_id ?? "",
      name: rest?.name ?? "Unknown restaurant",
      city: rest?.city ?? "",
    },
    deliveryAddressId: order.delivery_address_id,
    status: order.status,
    items: itemsRes.rows.map((item) => ({
      id: item.id,
      dishId: item.dish_id,
      dishName: item.dish_name_snapshot,
      quantity: Number(item.quantity),
      unitPrice: Number(item.unit_price),
      lineTotal: Number(item.line_total),
    })),
    charges: {
      subtotal: Number(order.subtotal),
      deliveryFee: Number(order.delivery_fee),
      platformFee: Number(order.platform_fee),
      taxAmount: Number(order.tax_amount),
      totalAmount: Number(order.total_amount),
      currency: "INR",
    },
    etaMinutes: order.eta_minutes !== null ? Number(order.eta_minutes) : null,
    deliveryDistanceKm:
      order.delivery_distance_km !== null ? Number(order.delivery_distance_km) : null,
    prepMinutes: order.prep_minutes !== null ? Number(order.prep_minutes) : null,
    travelMinutes: order.travel_minutes !== null ? Number(order.travel_minutes) : null,
    cancellationReason: order.cancellation_reason,
    events: eventsRes.rows.map((ev) => ({
      id: ev.id,
      fromStatus: ev.from_status,
      toStatus: ev.to_status,
      note: ev.note,
      createdAt: toIso(ev.created_at),
    })),
    createdAt: toIso(order.created_at),
    updatedAt: toIso(order.updated_at),
  };
}

export async function placeOrderFromCart(
  db: DatabaseClient,
  userId: string,
  input: PlaceOrderRequest,
  ipAddress?: string,
): Promise<OrderView> {
  const pendingAudits: SecurityAuditRecord[] = [];
  let result: OrderView;
  try {
    result = await db.transaction(async (tx) => {
    const cartRes = await tx.query<CartRow>(
      `SELECT * FROM carts WHERE user_id = $1 AND status = 'active' LIMIT 1 FOR UPDATE`,
      [userId],
    );
    const cart = cartRes.rows[0];
    if (!cart || !cart.restaurant_id) {
      throw new HttpError(400, "CART_EMPTY", "Your cart is empty. Add items before placing an order.");
    }

    const itemsRes = await tx.query<JoinedCartItemRow>(
      `
      SELECT
        ci.*,
        d.external_id AS dish_external_id,
        d.name AS dish_name,
        d.veg_type AS dish_veg_type,
        d.jain_friendly AS dish_jain_friendly,
        d.allergens AS dish_allergens,
        d.prep_minutes AS dish_prep_minutes,
        d.price AS current_price
      FROM cart_items ci
      INNER JOIN dishes d ON d.id = ci.dish_id
      WHERE ci.cart_id = $1
      ORDER BY ci.created_at ASC
      `,
      [cart.id],
    );
    if (itemsRes.rows.length === 0) {
      throw new HttpError(400, "CART_EMPTY", "Your cart is empty. Add items before placing an order.");
    }

    // Re-check restaurant availability inside the transaction at order placement time.
    const restRes = await tx.query<RestaurantRow>(
      `SELECT * FROM restaurants WHERE id = $1 LIMIT 1 FOR UPDATE`,
      [cart.restaurant_id],
    );
    const restaurant = restRes.rows[0];
    if (!restaurant) {
      throw new HttpError(404, "RESTAURANT_NOT_FOUND", "Restaurant no longer exists.");
    }
    if (!restaurant.is_open) {
      throw new HttpError(
        409,
        "RESTAURANT_CLOSED",
        `${restaurant.name} (${restaurant.external_id}) is currently closed and cannot accept new orders.`,
      );
    }

    const address = await getDefaultAddress(tx, userId, input.deliveryAddressId);
    const maxPrep = Math.max(...itemsRes.rows.map((item) => Number(item.dish_prep_minutes)));

    const userLat = input.lat ?? address?.lat ?? null;
    const userLng = input.lng ?? address?.lng ?? null;
    const coordinateSource =
      input.lat !== undefined && input.lng !== undefined
        ? "request"
        : address?.lat !== null && address?.lat !== undefined
          ? "user_address"
          : undefined;

    const eta = calculateEta({
      restaurantLat: Number(restaurant.lat),
      restaurantLng: Number(restaurant.lng),
      restaurantCity: restaurant.city,
      prepMinutes: maxPrep,
      userLat,
      userLng,
      coordinateSource,
    });

    const chargeItems = itemsRes.rows.map((row) => ({
      unitPrice: Number(row.current_price),
      quantity: Number(row.quantity),
    }));
    const charges = calculateCharges(chargeItems, eta.distanceKm);

    // TrustShield re-check (city, diet, allergen, budget, high-value > ₹2,000) at direct order placement
    const shieldProfile = await loadTrustShieldProfile(tx, userId);
    const cityCheck = checkCityMatchPolicy(shieldProfile.city, restaurant.city, restaurant.name);
    if (!cityCheck.allowed) {
      pendingAudits.push({
        userId,
        action: "security.city_mismatch_blocked",
        resourceType: "order",
        resourceId: restaurant.external_id,
        metadata: { stage: "place_order_direct", ...cityCheck.details },
        ipAddress: ipAddress ?? null,
      });
      throw new HttpError(
        422,
        cityCheck.code ?? "CITY_MISMATCH",
        cityCheck.reason ?? "Cross-city ordering is not allowed.",
      );
    }
    for (const row of itemsRes.rows) {
      const safety = checkDishRowSafety(shieldProfile, {
        id: row.dish_id,
        external_id: row.dish_external_id,
        name: row.dish_name,
        veg_type: row.dish_veg_type,
        jain_friendly: row.dish_jain_friendly,
        allergens: row.dish_allergens,
        price: Number(row.current_price),
      });
      if (!safety.allowed) {
        pendingAudits.push({
          userId,
          action:
            safety.code === "DIET_VIOLATION" || safety.code === "DIET_DATA_UNCERTAIN"
              ? "security.diet_violation_blocked"
              : "security.allergen_violation_blocked",
          resourceType: "order",
          resourceId: row.dish_external_id,
          metadata: { stage: "place_order_direct", code: safety.code, dishName: row.dish_name },
          ipAddress: ipAddress ?? null,
        });
        throw mapPolicyDecisionToHttpError(safety);
      }
    }
    const directBudgetCheck = checkOrderBudgetDecision(charges.totalAmount, shieldProfile.budget, false);
    if (!directBudgetCheck.allowed) {
      pendingAudits.push({
        userId,
        action:
          directBudgetCheck.code === "HIGH_VALUE_CONFIRMATION_REQUIRED"
            ? "security.high_value_approval_required"
            : "security.budget_exceeded_blocked",
        resourceType: "order",
        resourceId: cart.id,
        metadata: {
          stage: "place_order_direct",
          totalAmount: charges.totalAmount,
          userBudget: shieldProfile.budget,
        },
        ipAddress: ipAddress ?? null,
      });
      throw mapPolicyDecisionToHttpError(directBudgetCheck);
    }

    const orderRes = await tx.query<OrderRow>(
      `
      INSERT INTO orders (
        user_id, restaurant_id, delivery_address_id, status,
        subtotal, delivery_fee, tax_amount, platform_fee, total_amount,
        eta_minutes, delivery_distance_km, prep_minutes, travel_minutes
      )
      VALUES ($1, $2, $3, 'PLACED', $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING *
      `,
      [
        userId,
        restaurant.id,
        address?.id ?? null,
        charges.subtotal,
        charges.deliveryFee,
        charges.taxAmount,
        charges.platformFee,
        charges.totalAmount,
        eta.etaMinutes,
        eta.distanceKm,
        eta.prepMinutes,
        eta.travelMinutes,
      ],
    );
    const order = orderRes.rows[0];
    if (!order) throw new Error("Failed to insert order.");

    for (const row of itemsRes.rows) {
      const unitPrice = Number(row.current_price);
      const qty = Number(row.quantity);
      await tx.query(
        `
        INSERT INTO order_items (order_id, dish_id, dish_name_snapshot, quantity, unit_price, line_total)
        VALUES ($1, $2, $3, $4, $5, $6)
        `,
        [order.id, row.dish_id, row.dish_name, qty, unitPrice, unitPrice * qty],
      );
    }

    await tx.query(
      `
      INSERT INTO order_events (order_id, from_status, to_status, actor_user_id, note)
      VALUES ($1, NULL, 'PLACED', $2, 'Order placed from active cart')
      `,
      [order.id, userId],
    );

    await tx.query(`UPDATE carts SET status = 'converted' WHERE id = $1`, [cart.id]);

    await writeAuditLog(tx, {
      userId,
      action: "order.placed",
      resourceType: "order",
      resourceId: order.id,
      metadata: {
        restaurantExternalId: restaurant.external_id,
        totalAmount: charges.totalAmount,
        etaMinutes: eta.etaMinutes,
      },
      ipAddress: ipAddress ?? null,
    });

    return hydrateOrderView(tx, order);
  });
  } catch (error) {
    for (const ev of pendingAudits) await recordSecurityEvent(db, ev);
    throw error;
  }
  return result;
}

async function loadOwnedOrderRow(
  tx: QueryExecutor,
  userId: string,
  orderId: string,
  forUpdate: boolean = false,
): Promise<OrderRow> {
  const lock = forUpdate ? " FOR UPDATE" : "";
  const res = await tx.query<OrderRow>(
    `SELECT * FROM orders WHERE id = $1 LIMIT 1${lock}`,
    [orderId],
  );
  const order = res.rows[0];
  if (!order) {
    throw new HttpError(404, "ORDER_NOT_FOUND", "Order not found.");
  }
  if (order.user_id !== userId) {
    await writeAuditLog(tx, {
      userId,
      action: "order.access_denied",
      resourceType: "order",
      resourceId: orderId,
      metadata: { reason: "ownership_mismatch" },
    });
    throw new HttpError(403, "FORBIDDEN", "You do not have permission to access this order.");
  }
  return order;
}

export async function listOwnedOrders(
  db: QueryExecutor,
  userId: string,
  query: OrdersQuery,
): Promise<{ orders: OrderView[]; pagination: PaginationMeta }> {
  const conditions: string[] = ["user_id = $1"];
  const params: unknown[] = [userId];

  if (query.status) {
    params.push(query.status);
    conditions.push(`status = $${params.length}`);
  }

  const where = `WHERE ${conditions.join(" AND ")}`;
  const countRes = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM orders ${where}`,
    params,
  );
  const total = Number(countRes.rows[0]?.count ?? 0);

  const offset = (query.page - 1) * query.limit;
  const rowsRes = await db.query<OrderRow>(
    `
    SELECT * FROM orders
    ${where}
    ORDER BY created_at DESC
    LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `,
    [...params, query.limit, offset],
  );

  const orders: OrderView[] = [];
  for (const row of rowsRes.rows) {
    orders.push(await hydrateOrderView(db, row));
  }

  return {
    orders,
    pagination: makePagination(query.page, query.limit, total),
  };
}

export async function getOwnedOrder(
  db: QueryExecutor,
  userId: string,
  orderId: string,
): Promise<OrderView> {
  const order = await loadOwnedOrderRow(db, userId, orderId);
  return hydrateOrderView(db, order);
}

export async function advanceOwnedOrder(
  db: DatabaseClient,
  userId: string,
  orderId: string,
  targetStatus?: OrderStatus,
  note?: string,
  ipAddress?: string,
): Promise<OrderView> {
  return db.transaction(async (tx) => {
    const order = await loadOwnedOrderRow(tx, userId, orderId, true);
    const nextStatus = targetStatus ?? getNextLifecycleStatus(order.status);
    if (!nextStatus) {
      throw new HttpError(
        409,
        "ORDER_TERMINAL_STATE",
        `Order is already in terminal state ${order.status}.`,
      );
    }

    assertValidTransition(order.status, nextStatus);

    const tsCol = statusTimestampColumn(nextStatus);
    const updatedRes = tsCol
      ? await tx.query<OrderRow>(
          `
          UPDATE orders
          SET status = $2, ${tsCol} = NOW()
          WHERE id = $1 AND user_id = $3
          RETURNING *
          `,
          [order.id, nextStatus, userId],
        )
      : await tx.query<OrderRow>(
          `
          UPDATE orders
          SET status = $2
          WHERE id = $1 AND user_id = $3
          RETURNING *
          `,
          [order.id, nextStatus, userId],
        );

    const updated = updatedRes.rows[0];
    if (!updated) throw new Error("Failed to update order status.");

    await tx.query(
      `
      INSERT INTO order_events (order_id, from_status, to_status, actor_user_id, note)
      VALUES ($1, $2, $3, $4, $5)
      `,
      [order.id, order.status, nextStatus, userId, note ?? "Lifecycle simulator transition"],
    );

    await writeAuditLog(tx, {
      userId,
      action: "order.status_changed",
      resourceType: "order",
      resourceId: order.id,
      metadata: { from: order.status, to: nextStatus },
      ipAddress: ipAddress ?? null,
    });

    return hydrateOrderView(tx, updated);
  });
}

export async function scanDispatchOwnedOrder(
  db: DatabaseClient,
  userId: string,
  orderId: string,
  pickupCode: string,
  note?: string,
  ipAddress?: string,
): Promise<OrderView> {
  return db.transaction(async (tx) => {
    const order = await loadOwnedOrderRow(tx, userId, orderId, true);
    const expectedCode = deriveOrderPickupCode(order.id);
    if (pickupCode.trim().toUpperCase() !== expectedCode) {
      throw new HttpError(
        400,
        "INVALID_PICKUP_CODE",
        `Pickup QR code did not match this order. Expected format TWG-XXXXXX.`,
      );
    }

    if (order.status === "OUT_FOR_DELIVERY" || order.status === "DELIVERED" || order.status === "CANCELLED") {
      throw new HttpError(
        409,
        "INVALID_ORDER_TRANSITION",
        `Cannot dispatch order from status ${order.status}.`,
      );
    }

    const stepsToOut: Array<{ from: OrderStatus; to: OrderStatus; eventNote: string }> = [];
    if (order.status === "PLACED") {
      stepsToOut.push(
        { from: "PLACED", to: "ACCEPTED", eventNote: "Kitchen accepted order" },
        { from: "ACCEPTED", to: "PREPARING", eventNote: "Food prepared & sealed for pickup" },
        { from: "PREPARING", to: "OUT_FOR_DELIVERY", eventNote: note ?? `Rider scanned pickup QR (${expectedCode}) — rider nikal gaya!` },
      );
    } else if (order.status === "ACCEPTED") {
      stepsToOut.push(
        { from: "ACCEPTED", to: "PREPARING", eventNote: "Food prepared & sealed for pickup" },
        { from: "PREPARING", to: "OUT_FOR_DELIVERY", eventNote: note ?? `Rider scanned pickup QR (${expectedCode}) — rider nikal gaya!` },
      );
    } else if (order.status === "PREPARING") {
      stepsToOut.push({
        from: "PREPARING",
        to: "OUT_FOR_DELIVERY",
        eventNote: note ?? `Rider scanned pickup QR (${expectedCode}) — rider nikal gaya!`,
      });
    }

    let currentRow = order;
    for (const step of stepsToOut) {
      assertValidTransition(currentRow.status, step.to);
      const tsCol = statusTimestampColumn(step.to);
      const res = tsCol
        ? await tx.query<OrderRow>(
            `UPDATE orders SET status = $2, ${tsCol} = NOW() WHERE id = $1 AND user_id = $3 RETURNING *`,
            [order.id, step.to, userId],
          )
        : await tx.query<OrderRow>(
            `UPDATE orders SET status = $2 WHERE id = $1 AND user_id = $3 RETURNING *`,
            [order.id, step.to, userId],
          );
      if (!res.rows[0]) throw new Error("Failed to transition order during pickup scan.");
      currentRow = res.rows[0];
      await tx.query(
        `INSERT INTO order_events (order_id, from_status, to_status, actor_user_id, note) VALUES ($1, $2, $3, $4, $5)`,
        [order.id, step.from, step.to, userId, step.eventNote],
      );
    }

    await writeAuditLog(tx, {
      userId,
      action: "order.pickup_qr_scanned",
      resourceType: "order",
      resourceId: order.id,
      metadata: { from: order.status, to: currentRow.status, codeMatched: true },
      ipAddress: ipAddress ?? null,
    });

    return hydrateOrderView(tx, currentRow);
  });
}

export async function cancelOwnedOrder(
  db: DatabaseClient,
  userId: string,
  orderId: string,
  reason?: string,
  ipAddress?: string,
): Promise<OrderView> {
  return db.transaction(async (tx) => {
    const order = await loadOwnedOrderRow(tx, userId, orderId, true);
    if (!canCancelOrder(order.status)) {
      throw new HttpError(
        409,
        "ORDER_NOT_CANCELLABLE",
        `Orders in status ${order.status} cannot be cancelled.`,
      );
    }

    const updatedRes = await tx.query<OrderRow>(
      `
      UPDATE orders
      SET status = 'CANCELLED', cancelled_at = NOW(), cancellation_reason = $3
      WHERE id = $1 AND user_id = $2
      RETURNING *
      `,
      [order.id, userId, reason ?? "Cancelled by user"],
    );
    const updated = updatedRes.rows[0];
    if (!updated) throw new Error("Failed to cancel order.");

    await tx.query(
      `
      INSERT INTO order_events (order_id, from_status, to_status, actor_user_id, note)
      VALUES ($1, $2, 'CANCELLED', $3, $4)
      `,
      [order.id, order.status, userId, reason ?? "Cancelled by user"],
    );

    await writeAuditLog(tx, {
      userId,
      action: "order.cancelled",
      resourceType: "order",
      resourceId: order.id,
      metadata: { from: order.status, reason: reason ?? "Cancelled by user" },
      ipAddress: ipAddress ?? null,
    });

    return hydrateOrderView(tx, updated);
  });
}

/* -------------------------------------------------------------------------- */
/* Phase 4: Order Confirmation Handshake (preview_order -> place_order)       */
/* -------------------------------------------------------------------------- */

const DEFAULT_CONFIRMATION_TTL_SECONDS = 300; // 5 minutes

export function computeCartSnapshotHash(
  restaurantId: string,
  items: ReadonlyArray<{ dishId: string; quantity: number; unitPrice: number }>,
  charges: CartCharges,
): string {
  const canonicalItems = [...items]
    .map((item) => ({
      dishId: item.dishId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    }))
    .sort((a, b) => a.dishId.localeCompare(b.dishId));

  const payload = JSON.stringify({
    restaurantId,
    items: canonicalItems,
    subtotal: charges.subtotal,
    deliveryFee: charges.deliveryFee,
    platformFee: charges.platformFee,
    taxAmount: charges.taxAmount,
    totalAmount: charges.totalAmount,
  });

  return crypto.createHash("sha256").update(payload).digest("hex");
}

/**
 * Validate active cart, recompute deterministic charges & ETA, store a hashed
 * single-use confirmation record linked strictly to userId + cartId.
 */
export async function previewOrderFromCart(
  db: DatabaseClient,
  userId: string,
  input: PreviewOrderRequest,
  options: { ttlSeconds?: number; ipAddress?: string } = {},
): Promise<OrderPreviewView> {
  const ttlSeconds = options.ttlSeconds ?? DEFAULT_CONFIRMATION_TTL_SECONDS;
  const pendingAudits: SecurityAuditRecord[] = [];
  let result: OrderPreviewView;
  try {
    result = await db.transaction(async (tx) => {
    const cartRes = await tx.query<CartRow>(
      `SELECT * FROM carts WHERE user_id = $1 AND status = 'active' LIMIT 1 FOR UPDATE`,
      [userId],
    );
    const cart = cartRes.rows[0];
    if (!cart || !cart.restaurant_id) {
      throw new HttpError(400, "CART_EMPTY", "Your cart is empty. Add items before previewing an order.");
    }

    const itemsRes = await tx.query<JoinedCartItemRow>(
      `
      SELECT
        ci.*,
        d.external_id AS dish_external_id,
        d.name AS dish_name,
        d.veg_type AS dish_veg_type,
        d.jain_friendly AS dish_jain_friendly,
        d.allergens AS dish_allergens,
        d.prep_minutes AS dish_prep_minutes,
        d.price AS current_price
      FROM cart_items ci
      INNER JOIN dishes d ON d.id = ci.dish_id
      WHERE ci.cart_id = $1
      ORDER BY ci.created_at ASC
      `,
      [cart.id],
    );

    if (itemsRes.rows.length === 0) {
      throw new HttpError(400, "CART_EMPTY", "Your cart is empty. Add items before previewing an order.");
    }

    const restRes = await tx.query<RestaurantRow>(
      `SELECT * FROM restaurants WHERE id = $1 LIMIT 1 FOR UPDATE`,
      [cart.restaurant_id],
    );
    const restaurant = restRes.rows[0];
    if (!restaurant) {
      throw new HttpError(404, "RESTAURANT_NOT_FOUND", "Restaurant no longer exists.");
    }
    if (!restaurant.is_open) {
      throw new HttpError(
        409,
        "RESTAURANT_CLOSED",
        `${restaurant.name} (${restaurant.external_id}) is currently closed and cannot accept new orders.`,
      );
    }

    const address = await getDefaultAddress(tx, userId, input.deliveryAddressId);
    const maxPrep = Math.max(...itemsRes.rows.map((item) => Number(item.dish_prep_minutes)));
    const userLat = input.lat ?? address?.lat ?? null;
    const userLng = input.lng ?? address?.lng ?? null;
    const coordinateSource =
      input.lat !== undefined && input.lng !== undefined
        ? "request"
        : address?.lat !== null && address?.lat !== undefined
          ? "user_address"
          : undefined;

    const eta = calculateEta({
      restaurantLat: Number(restaurant.lat),
      restaurantLng: Number(restaurant.lng),
      restaurantCity: restaurant.city,
      prepMinutes: maxPrep,
      userLat,
      userLng,
      coordinateSource,
    });

    const items: CartItemView[] = itemsRes.rows.map((row) => ({
      id: row.id,
      dishId: row.dish_id,
      dishExternalId: row.dish_external_id,
      name: row.dish_name,
      vegType: row.dish_veg_type,
      jainFriendly: row.dish_jain_friendly,
      allergens: row.dish_allergens,
      prepMinutes: Number(row.dish_prep_minutes),
      quantity: Number(row.quantity),
      unitPrice: Number(row.current_price),
      lineTotal: Number(row.current_price) * Number(row.quantity),
    }));

    const charges = calculateCharges(items, eta.distanceKm);

    // TrustShield validation at order preview (city, diet, allergen, budget)
    const shieldProfile = await loadTrustShieldProfile(tx, userId);
    const previewCityCheck = checkCityMatchPolicy(shieldProfile.city, restaurant.city, restaurant.name);
    if (!previewCityCheck.allowed) {
      pendingAudits.push({
        userId,
        action: "security.city_mismatch_blocked",
        resourceType: "order_preview",
        resourceId: restaurant.external_id,
        metadata: { stage: "preview_order", ...previewCityCheck.details },
        ipAddress: options.ipAddress ?? null,
      });
      throw new HttpError(
        422,
        previewCityCheck.code ?? "CITY_MISMATCH",
        previewCityCheck.reason ?? "Cross-city ordering is not allowed.",
      );
    }
    for (const row of itemsRes.rows) {
      const safety = checkDishRowSafety(shieldProfile, {
        id: row.dish_id,
        external_id: row.dish_external_id,
        name: row.dish_name,
        veg_type: row.dish_veg_type,
        jain_friendly: row.dish_jain_friendly,
        allergens: row.dish_allergens,
        price: Number(row.current_price),
      });
      if (!safety.allowed) {
        pendingAudits.push({
          userId,
          action:
            safety.code === "DIET_VIOLATION" || safety.code === "DIET_DATA_UNCERTAIN"
              ? "security.diet_violation_blocked"
              : "security.allergen_violation_blocked",
          resourceType: "order_preview",
          resourceId: row.dish_external_id,
          metadata: { stage: "preview_order", code: safety.code, dishName: row.dish_name },
          ipAddress: options.ipAddress ?? null,
        });
        throw mapPolicyDecisionToHttpError(safety);
      }
    }
    const previewBudgetCheck = checkOrderBudgetDecision(charges.totalAmount, shieldProfile.budget);
    if (!previewBudgetCheck.allowed) {
      pendingAudits.push({
        userId,
        action: "security.budget_exceeded_blocked",
        resourceType: "order_preview",
        resourceId: cart.id,
        metadata: {
          stage: "preview_order",
          totalAmount: charges.totalAmount,
          userBudget: shieldProfile.budget,
        },
        ipAddress: options.ipAddress ?? null,
      });
      throw mapPolicyDecisionToHttpError(previewBudgetCheck);
    }
    const requiresHighValueApproval = previewBudgetCheck.requiresHighValueApproval;

    const cartSnapshotHash = computeCartSnapshotHash(restaurant.id, items, charges);

    const confirmationId = `cfm_${generateOpaqueToken(24)}`;
    const tokenHash = hashToken(confirmationId);
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    // Revoke any stale pending confirmations for this user's cart
    await tx.query(
      `
      UPDATE order_confirmations
      SET status = 'revoked'
      WHERE user_id = $1 AND cart_id = $2 AND status = 'pending'
      `,
      [userId, cart.id],
    );

    const insertRes = await tx.query<OrderConfirmationRow>(
      `
      INSERT INTO order_confirmations (
        order_id, user_id, cart_id, delivery_address_id, token_hash, status,
        cart_snapshot_hash, expected_subtotal, expected_delivery_fee,
        expected_tax_amount, expected_platform_fee, expected_total,
        expected_eta_minutes, expected_distance_km, expected_prep_minutes,
        expected_travel_minutes, requires_high_value_approval, expires_at
      )
      VALUES (NULL, $1, $2, $3, $4, 'pending', $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
      RETURNING *
      `,
      [
        userId,
        cart.id,
        address?.id ?? null,
        tokenHash,
        cartSnapshotHash,
        charges.subtotal,
        charges.deliveryFee,
        charges.taxAmount,
        charges.platformFee,
        charges.totalAmount,
        eta.etaMinutes,
        eta.distanceKm,
        eta.prepMinutes,
        eta.travelMinutes,
        requiresHighValueApproval,
        expiresAt.toISOString(),
      ],
    );

    await writeAuditLog(tx, {
      userId,
      action: "order.previewed",
      resourceType: "order_confirmation",
      resourceId: insertRes.rows[0]?.id ?? null,
      metadata: {
        cartId: cart.id,
        restaurantExternalId: restaurant.external_id,
        expectedTotal: charges.totalAmount,
        requiresHighValueApproval,
        expiresAt: expiresAt.toISOString(),
      },
      ipAddress: options.ipAddress ?? null,
    });

    return {
      confirmationId,
      expiresAt: expiresAt.toISOString(),
      cartSnapshotHash,
      deliveryAddressId: address?.id ?? null,
      requiresHighValueApproval,
      highValueThresholdInr: TRUSTSHIELD_HIGH_VALUE_THRESHOLD_INR,
      restaurant: {
        id: restaurant.id,
        externalId: restaurant.external_id,
        name: restaurant.name,
        city: restaurant.city,
        isOpen: restaurant.is_open,
      },
      items,
      charges,
      eta,
    };
  });
  } catch (error) {
    for (const ev of pendingAudits) await recordSecurityEvent(db, ev);
    throw error;
  }
  return result;
}

/**
 * Atomically consume a valid confirmationId from preview_order and place the order.
 * Verifies: existence, user ownership, non-expiry, single-use, active cart integrity,
 * live restaurant availability, and exact snapshot/total match.
 */
export async function confirmOrderFromPreview(
  db: DatabaseClient,
  userId: string,
  confirmationId: string,
  ipAddress?: string,
  options: { highValueConfirmed?: boolean } = {},
): Promise<OrderView> {
  const tokenHash = hashToken(confirmationId.trim());

  const outcome = await db.transaction(
    async (tx): Promise<{ kind: "order"; order: OrderView } | { kind: "error"; error: HttpError }> => {
      const confRes = await tx.query<OrderConfirmationRow>(
        `SELECT * FROM order_confirmations WHERE token_hash = $1 LIMIT 1 FOR UPDATE`,
        [tokenHash],
      );
      const confirmation = confRes.rows[0];
      if (!confirmation) {
        return {
          kind: "error",
          error: new HttpError(404, "INVALID_CONFIRMATION_ID", "Confirmation ID was not found."),
        };
      }

      if (confirmation.user_id !== userId) {
        await writeAuditLog(tx, {
          userId,
          action: "confirmation.access_denied",
          resourceType: "order_confirmation",
          resourceId: confirmation.id,
          metadata: { reason: "ownership_mismatch" },
          ipAddress: ipAddress ?? null,
        });
        return {
          kind: "error",
          error: new HttpError(403, "FORBIDDEN", "This confirmation ID does not belong to you."),
        };
      }

      if (confirmation.status === "confirmed") {
        return {
          kind: "error",
          error: new HttpError(
            409,
            "CONFIRMATION_ALREADY_USED",
            "This confirmation ID has already been used to place an order.",
          ),
        };
      }

      if (confirmation.status === "expired") {
        return {
          kind: "error",
          error: new HttpError(
            410,
            "CONFIRMATION_EXPIRED",
            "This confirmation ID has expired. Run preview_order again.",
          ),
        };
      }

      if (confirmation.status !== "pending") {
        return {
          kind: "error",
          error: new HttpError(
            409,
            "CONFIRMATION_INVALID_STATE",
            `Confirmation ID cannot be used (status: ${confirmation.status}).`,
          ),
        };
      }

      const expiresAtMs =
        confirmation.expires_at instanceof Date
          ? confirmation.expires_at.getTime()
          : new Date(confirmation.expires_at).getTime();

      if (expiresAtMs <= Date.now()) {
        await tx.query(
          `UPDATE order_confirmations SET status = 'expired' WHERE id = $1 AND status = 'pending'`,
          [confirmation.id],
        );
        return {
          kind: "error",
          error: new HttpError(
            410,
            "CONFIRMATION_EXPIRED",
            "This confirmation ID has expired. Run preview_order again.",
          ),
        };
      }

      if (!confirmation.cart_id) {
        return {
          kind: "error",
          error: new HttpError(409, "CART_CHANGED_OR_EMPTY", "Confirmation is not bound to an active cart."),
        };
      }

      const cartRes = await tx.query<CartRow>(
        `SELECT * FROM carts WHERE id = $1 AND user_id = $2 AND status = 'active' LIMIT 1 FOR UPDATE`,
        [confirmation.cart_id, userId],
      );
      const cart = cartRes.rows[0];
      if (!cart || !cart.restaurant_id) {
        return {
          kind: "error",
          error: new HttpError(
            409,
            "CART_TAMPERED_AFTER_PREVIEW",
            "Active cart has changed or is no longer available. Run preview_order again.",
          ),
        };
      }

      const restRes = await tx.query<RestaurantRow>(
        `SELECT * FROM restaurants WHERE id = $1 LIMIT 1 FOR UPDATE`,
        [cart.restaurant_id],
      );
      const restaurant = restRes.rows[0];
      if (!restaurant) {
        return {
          kind: "error",
          error: new HttpError(404, "RESTAURANT_NOT_FOUND", "Restaurant no longer exists."),
        };
      }
      if (!restaurant.is_open) {
        return {
          kind: "error",
          error: new HttpError(
            409,
            "RESTAURANT_CLOSED",
            `${restaurant.name} (${restaurant.external_id}) is currently closed and cannot accept new orders.`,
          ),
        };
      }

      const itemsRes = await tx.query<JoinedCartItemRow>(
        `
        SELECT
          ci.*,
          d.external_id AS dish_external_id,
          d.name AS dish_name,
          d.veg_type AS dish_veg_type,
          d.jain_friendly AS dish_jain_friendly,
          d.allergens AS dish_allergens,
          d.prep_minutes AS dish_prep_minutes,
          d.price AS current_price
        FROM cart_items ci
        INNER JOIN dishes d ON d.id = ci.dish_id
        WHERE ci.cart_id = $1
        ORDER BY ci.created_at ASC
        `,
        [cart.id],
      );

      if (itemsRes.rows.length === 0) {
        return {
          kind: "error",
          error: new HttpError(
            409,
            "CART_TAMPERED_AFTER_PREVIEW",
            "Your cart is now empty. Run preview_order again.",
          ),
        };
      }

      const liveItems = itemsRes.rows.map((row) => ({
        dishId: row.dish_id,
        quantity: Number(row.quantity),
        unitPrice: Number(row.current_price),
      }));

      const liveDistanceKm =
        confirmation.expected_distance_km !== null
          ? Number(confirmation.expected_distance_km)
          : 0;
      const liveCharges = calculateCharges(liveItems, liveDistanceKm);
      const liveHash = computeCartSnapshotHash(restaurant.id, liveItems, liveCharges);

      if (
        liveHash !== confirmation.cart_snapshot_hash ||
        liveCharges.totalAmount !== Number(confirmation.expected_total)
      ) {
        await writeAuditLog(tx, {
          userId,
          action: "confirmation.integrity_mismatch",
          resourceType: "order_confirmation",
          resourceId: confirmation.id,
          metadata: {
            expectedTotal: Number(confirmation.expected_total),
            liveTotal: liveCharges.totalAmount,
          },
          ipAddress: ipAddress ?? null,
        });
        return {
          kind: "error",
          error: new HttpError(
            409,
            "CART_TAMPERED_AFTER_PREVIEW",
            "Cart contents or prices changed after preview_order. Run preview_order again to confirm the updated total.",
          ),
        };
      }

      // TrustShield final re-check at order placement (city, diet, allergen, budget, > ₹2,000 approval)
      const shieldProfile = await loadTrustShieldProfile(tx, userId);
      const finalCityCheck = checkCityMatchPolicy(shieldProfile.city, restaurant.city, restaurant.name);
      if (!finalCityCheck.allowed) {
        await writeAuditLog(tx, {
          userId,
          action: "security.city_mismatch_blocked",
          resourceType: "order_confirmation",
          resourceId: confirmation.id,
          metadata: { stage: "place_order", ...finalCityCheck.details },
          ipAddress: ipAddress ?? null,
        });
        return {
          kind: "error",
          error: new HttpError(
            422,
            finalCityCheck.code ?? "CITY_MISMATCH",
            finalCityCheck.reason ?? "Cross-city ordering is not allowed.",
          ),
        };
      }
      for (const row of itemsRes.rows) {
        const safety = checkDishRowSafety(shieldProfile, {
          id: row.dish_id,
          external_id: row.dish_external_id,
          name: row.dish_name,
          veg_type: row.dish_veg_type,
          jain_friendly: row.dish_jain_friendly,
          allergens: row.dish_allergens,
          price: Number(row.current_price),
        });
        if (!safety.allowed) {
          await writeAuditLog(tx, {
            userId,
            action:
              safety.code === "DIET_VIOLATION" || safety.code === "DIET_DATA_UNCERTAIN"
                ? "security.diet_violation_blocked"
                : "security.allergen_violation_blocked",
            resourceType: "order_confirmation",
            resourceId: confirmation.id,
            metadata: { stage: "place_order", code: safety.code, dishName: row.dish_name },
            ipAddress: ipAddress ?? null,
          });
          return {
            kind: "error",
            error: mapPolicyDecisionToHttpError(safety),
          };
        }
      }

      const requiresHighValue =
        Boolean(confirmation.requires_high_value_approval) ||
        liveCharges.totalAmount > TRUSTSHIELD_HIGH_VALUE_THRESHOLD_INR;
      const finalBudgetCheck = checkOrderBudgetDecision(
        liveCharges.totalAmount,
        shieldProfile.budget,
        requiresHighValue ? Boolean(options.highValueConfirmed) : true,
      );
      if (!finalBudgetCheck.allowed) {
        await writeAuditLog(tx, {
          userId,
          action:
            finalBudgetCheck.code === "HIGH_VALUE_CONFIRMATION_REQUIRED"
              ? "security.high_value_approval_required"
              : "security.budget_exceeded_blocked",
          resourceType: "order_confirmation",
          resourceId: confirmation.id,
          metadata: {
            stage: "place_order",
            totalAmount: liveCharges.totalAmount,
            userBudget: shieldProfile.budget,
            threshold: TRUSTSHIELD_HIGH_VALUE_THRESHOLD_INR,
          },
          ipAddress: ipAddress ?? null,
        });
        return {
          kind: "error",
          error: mapPolicyDecisionToHttpError(finalBudgetCheck),
        };
      }

      const orderRes = await tx.query<OrderRow>(
        `
        INSERT INTO orders (
          user_id, restaurant_id, delivery_address_id, status,
          subtotal, delivery_fee, tax_amount, platform_fee, total_amount,
          eta_minutes, delivery_distance_km, prep_minutes, travel_minutes
        )
        VALUES ($1, $2, $3, 'PLACED', $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING *
        `,
        [
          userId,
          restaurant.id,
          confirmation.delivery_address_id,
          liveCharges.subtotal,
          liveCharges.deliveryFee,
          liveCharges.taxAmount,
          liveCharges.platformFee,
          liveCharges.totalAmount,
          confirmation.expected_eta_minutes,
          confirmation.expected_distance_km,
          confirmation.expected_prep_minutes,
          confirmation.expected_travel_minutes,
        ],
      );
      const order = orderRes.rows[0];
      if (!order) throw new Error("Failed to create order.");

      for (const row of itemsRes.rows) {
        const unitPrice = Number(row.current_price);
        const qty = Number(row.quantity);
        await tx.query(
          `
          INSERT INTO order_items (order_id, dish_id, dish_name_snapshot, quantity, unit_price, line_total)
          VALUES ($1, $2, $3, $4, $5, $6)
          `,
          [order.id, row.dish_id, row.dish_name, qty, unitPrice, unitPrice * qty],
        );
      }

      // Atomically consume confirmation (guards against concurrent replay)
      const consumeRes = await tx.query(
        `
        UPDATE order_confirmations
        SET
          status = 'confirmed',
          confirmed_at = NOW(),
          order_id = $2,
          high_value_approved_at = CASE WHEN $4 THEN NOW() ELSE high_value_approved_at END
        WHERE id = $1 AND status = 'pending' AND user_id = $3
        `,
        [confirmation.id, order.id, userId, requiresHighValue && Boolean(options.highValueConfirmed)],
      );
      if ((consumeRes.rowCount ?? 0) !== 1) {
        throw new HttpError(
          409,
          "CONFIRMATION_ALREADY_USED",
          "Confirmation ID could not be consumed because it was already used.",
        );
      }

      await tx.query(
        `
        INSERT INTO order_events (order_id, from_status, to_status, actor_user_id, note)
        VALUES ($1, NULL, 'PLACED', $2, 'Order confirmed via preview_order handshake')
        `,
        [order.id, userId],
      );

      await tx.query(`UPDATE carts SET status = 'converted' WHERE id = $1`, [cart.id]);

      await writeAuditLog(tx, {
        userId,
        action: "order.placed",
        resourceType: "order",
        resourceId: order.id,
        metadata: {
          confirmationRowId: confirmation.id,
          restaurantExternalId: restaurant.external_id,
          totalAmount: liveCharges.totalAmount,
          etaMinutes: confirmation.expected_eta_minutes,
        },
        ipAddress: ipAddress ?? null,
      });

      const hydrated = await hydrateOrderView(tx, order);
      return { kind: "order", order: hydrated };
    },
  );

  if (outcome.kind === "error") {
    throw outcome.error;
  }
  return outcome.order;
}
