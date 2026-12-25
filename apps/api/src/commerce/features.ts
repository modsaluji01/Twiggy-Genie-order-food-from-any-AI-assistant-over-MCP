import crypto from "node:crypto";
import type {
  DatabaseClient,
  DishRow,
  GroupOrderItemRow,
  GroupOrderMemberRow,
  GroupOrderRow,
  OrderRow,
  QueryExecutor,
  RestaurantRow,
  UserPreferenceRow,
  UserRow,
} from "@twiggy/database";
import { TRUSTSHIELD_HIGH_VALUE_THRESHOLD_INR } from "@twiggy/security";
import { writeAuditLog } from "../auth/repository.js";
import { HttpError } from "./errors.js";
import { CITY_CENTROIDS, calculateEta } from "./eta.js";
import { calculateCharges } from "./pricing.js";
import { findDishRow } from "./repository.js";
import {
  checkCityMatchPolicy,
  checkDishRowSafety,
  checkOrderBudgetDecision,
  loadTrustShieldProfile,
  mapPolicyDecisionToHttpError,
  recordSecurityEvent,
  type SecurityAuditRecord,
} from "./trustshield.js";

/* -------------------------------------------------------------------------- */
/* 1. Group Ordering                                                          */
/* -------------------------------------------------------------------------- */

function generateInviteCode(): string {
  return `GRP-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

async function hydrateGroupView(tx: QueryExecutor, groupId: string, viewerUserId: string) {
  const gRes = await tx.query<GroupOrderRow>(
    `SELECT * FROM group_orders WHERE id = $1 LIMIT 1`,
    [groupId],
  );
  const group = gRes.rows[0];
  if (!group) throw new HttpError(404, "GROUP_NOT_FOUND", "Group order not found.");

  const membersRes = await tx.query<
    GroupOrderMemberRow & { full_name: string; email: string }
  >(
    `
    SELECT gm.*, u.full_name, u.email
    FROM group_order_members gm
    INNER JOIN users u ON u.id = gm.user_id
    WHERE gm.group_order_id = $1
    ORDER BY gm.joined_at ASC
    `,
    [group.id],
  );

  const isMember = membersRes.rows.some((m) => m.user_id === viewerUserId);
  if (!isMember) {
    throw new HttpError(403, "FORBIDDEN", "You are not a member of this group order.");
  }

  let restaurant: {
    id: string;
    externalId: string;
    name: string;
    city: string;
    isOpen: boolean;
    lat: number;
    lng: number;
  } | null = null;

  if (group.restaurant_id) {
    const rRes = await tx.query<RestaurantRow>(
      `SELECT * FROM restaurants WHERE id = $1 LIMIT 1`,
      [group.restaurant_id],
    );
    const r = rRes.rows[0];
    if (r) {
      restaurant = {
        id: r.id,
        externalId: r.external_id,
        name: r.name,
        city: r.city,
        isOpen: r.is_open,
        lat: Number(r.lat),
        lng: Number(r.lng),
      };
    }
  }

  const itemsRes = await tx.query<
    GroupOrderItemRow & {
      member_name: string;
      dish_external_id: string;
      dish_name: string;
      dish_veg_type: "veg" | "egg" | "nonveg";
      dish_jain_friendly: boolean;
      dish_allergens: string[];
      dish_prep_minutes: number;
      current_price: number;
    }
  >(
    `
    SELECT
      gi.*,
      u.full_name AS member_name,
      d.external_id AS dish_external_id,
      d.name AS dish_name,
      d.veg_type AS dish_veg_type,
      d.jain_friendly AS dish_jain_friendly,
      d.allergens AS dish_allergens,
      d.prep_minutes AS dish_prep_minutes,
      d.price AS current_price
    FROM group_order_items gi
    INNER JOIN users u ON u.id = gi.member_user_id
    INNER JOIN dishes d ON d.id = gi.dish_id
    WHERE gi.group_order_id = $1
    ORDER BY gi.created_at ASC
    `,
    [group.id],
  );

  const memberCompliance = new Map<string, { compliant: boolean; issues: string[]; subtotal: number }>();
  for (const m of membersRes.rows) {
    memberCompliance.set(m.user_id, { compliant: true, issues: [], subtotal: 0 });
  }

  const items = [];
  for (const row of itemsRes.rows) {
    const memberProfile = await loadTrustShieldProfile(tx, row.member_user_id);
    const safety = checkDishRowSafety(memberProfile, {
      id: row.dish_id,
      external_id: row.dish_external_id,
      name: row.dish_name,
      veg_type: row.dish_veg_type,
      jain_friendly: row.dish_jain_friendly,
      allergens: row.dish_allergens,
      price: Number(row.current_price),
    });
    const lineTotal = Number(row.current_price) * Number(row.quantity);
    const mc = memberCompliance.get(row.member_user_id);
    if (mc) {
      mc.subtotal += lineTotal;
      if (!safety.allowed) {
        mc.compliant = false;
        mc.issues.push(safety.reason ?? "Dietary/allergen policy violation");
      }
    }

    items.push({
      id: row.id,
      memberUserId: row.member_user_id,
      memberName: row.member_name,
      dishId: row.dish_id,
      dishExternalId: row.dish_external_id,
      name: row.dish_name,
      vegType: row.dish_veg_type,
      jainFriendly: row.dish_jain_friendly,
      allergens: row.dish_allergens,
      quantity: Number(row.quantity),
      unitPrice: Number(row.current_price),
      lineTotal,
      dietCompliant: safety.allowed,
    });
  }

  const maxPrep =
    itemsRes.rows.length > 0
      ? Math.max(...itemsRes.rows.map((i) => Number(i.dish_prep_minutes)))
      : 0;
  let hostLat: number | null = null;
  let hostLng: number | null = null;
  if (restaurant && items.length > 0) {
    const addrRes = await tx.query<{ lat: number | null; lng: number | null }>(
      `SELECT lat, lng FROM user_addresses WHERE user_id = $1 ORDER BY is_default DESC, updated_at DESC LIMIT 1`,
      [group.host_user_id],
    );
    hostLat = addrRes.rows[0]?.lat ?? null;
    hostLng = addrRes.rows[0]?.lng ?? null;
  }
  const eta =
    restaurant && items.length > 0
      ? calculateEta({
          restaurantLat: restaurant.lat,
          restaurantLng: restaurant.lng,
          restaurantCity: restaurant.city,
          prepMinutes: maxPrep,
          userLat: hostLat,
          userLng: hostLng,
          coordinateSource: hostLat !== null && hostLng !== null ? "user_address" : undefined,
        })
      : null;

  const charges = calculateCharges(items, eta?.distanceKm ?? 0);

  return {
    id: group.id,
    title: group.title,
    inviteCode: group.invite_code,
    hostUserId: group.host_user_id,
    status: group.status,
    finalOrderId: group.final_order_id,
    restaurant: restaurant
      ? {
          id: restaurant.id,
          externalId: restaurant.externalId,
          name: restaurant.name,
          city: restaurant.city,
          isOpen: restaurant.isOpen,
        }
      : null,
    members: membersRes.rows.map((m) => {
      const comp = memberCompliance.get(m.user_id) ?? {
        compliant: true,
        issues: [],
        subtotal: 0,
      };
      return {
        userId: m.user_id,
        name: m.full_name,
        role: m.role,
        diet: m.diet_snapshot,
        allergens: m.allergens_snapshot,
        subtotal: comp.subtotal,
        dietCompliant: comp.compliant,
        complianceIssues: comp.issues,
      };
    }),
    items,
    charges,
    eta,
    requiresHighValueApproval: charges.totalAmount > TRUSTSHIELD_HIGH_VALUE_THRESHOLD_INR,
    allMembersCompliant: [...memberCompliance.values()].every((m) => m.compliant),
  };
}

export async function createGroupOrder(db: DatabaseClient, hostUserId: string, title: string) {
  return db.transaction(async (tx) => {
    const profile = await loadTrustShieldProfile(tx, hostUserId);
    const inviteCode = generateInviteCode();

    const gRes = await tx.query<GroupOrderRow>(
      `
      INSERT INTO group_orders (host_user_id, invite_code, title, status)
      VALUES ($1, $2, $3, 'OPEN')
      RETURNING *
      `,
      [hostUserId, inviteCode, title],
    );
    const group = gRes.rows[0];
    if (!group) throw new Error("Failed to create group order.");

    await tx.query(
      `
      INSERT INTO group_order_members (group_order_id, user_id, role, diet_snapshot, allergens_snapshot)
      VALUES ($1, $2, 'host', $3, $4)
      `,
      [group.id, hostUserId, profile.diet, profile.allergens],
    );

    await writeAuditLog(tx, {
      userId: hostUserId,
      action: "group_order.created",
      resourceType: "group_order",
      resourceId: group.id,
      metadata: { inviteCode },
    });

    return hydrateGroupView(tx, group.id, hostUserId);
  });
}

export async function listUserGroupOrders(db: DatabaseClient, userId: string) {
  const res = await db.query<{ id: string }>(
    `
    SELECT go.id
    FROM group_orders go
    INNER JOIN group_order_members gm ON gm.group_order_id = go.id
    WHERE gm.user_id = $1
    ORDER BY go.updated_at DESC
    LIMIT 30
    `,
    [userId],
  );
  const views = [];
  for (const row of res.rows) {
    views.push(await hydrateGroupView(db, row.id, userId));
  }
  return views;
}

export async function getGroupOrderDetail(db: DatabaseClient, userId: string, groupId: string) {
  return hydrateGroupView(db, groupId, userId);
}

export async function joinGroupOrder(db: DatabaseClient, userId: string, inviteCode: string) {
  return db.transaction(async (tx) => {
    const gRes = await tx.query<GroupOrderRow>(
      `SELECT * FROM group_orders WHERE UPPER(invite_code) = UPPER($1) LIMIT 1`,
      [inviteCode.trim()],
    );
    const group = gRes.rows[0];
    if (!group) throw new HttpError(404, "GROUP_NOT_FOUND", "Invalid group invite code.");
    if (group.status !== "OPEN") {
      throw new HttpError(409, "GROUP_NOT_OPEN", "This group order is no longer accepting members.");
    }

    const profile = await loadTrustShieldProfile(tx, userId);
    await tx.query(
      `
      INSERT INTO group_order_members (group_order_id, user_id, role, diet_snapshot, allergens_snapshot)
      VALUES ($1, $2, 'member', $3, $4)
      ON CONFLICT (group_order_id, user_id) DO NOTHING
      `,
      [group.id, userId, profile.diet, profile.allergens],
    );

    return hydrateGroupView(tx, group.id, userId);
  });
}

export async function addGroupOrderItem(
  db: DatabaseClient,
  userId: string,
  groupId: string,
  dishIdOrExternal: string,
  quantity: number,
) {
  const pendingAudits: SecurityAuditRecord[] = [];
  try {
    return await db.transaction(async (tx) => {
      const gRes = await tx.query<GroupOrderRow>(
        `SELECT * FROM group_orders WHERE id = $1 LIMIT 1 FOR UPDATE`,
        [groupId],
      );
      const group = gRes.rows[0];
      if (!group) throw new HttpError(404, "GROUP_NOT_FOUND", "Group order not found.");
      if (group.status !== "OPEN") {
        throw new HttpError(409, "GROUP_NOT_OPEN", "This group order is locked or completed.");
      }

      const memRes = await tx.query<GroupOrderMemberRow>(
        `SELECT * FROM group_order_members WHERE group_order_id = $1 AND user_id = $2 LIMIT 1`,
        [group.id, userId],
      );
      if (!memRes.rows[0]) {
        throw new HttpError(403, "FORBIDDEN", "Join this group order before adding items.");
      }

      const dish = await findDishRow(tx, dishIdOrExternal);
      if (!dish) throw new HttpError(404, "DISH_NOT_FOUND", `Dish "${dishIdOrExternal}" not found.`);

      const rRes = await tx.query<RestaurantRow>(
        `SELECT * FROM restaurants WHERE id = $1 LIMIT 1`,
        [dish.restaurant_id],
      );
      const rest = rRes.rows[0];
      if (!rest || !rest.is_open) {
        throw new HttpError(409, "RESTAURANT_CLOSED", "Restaurant is currently closed.");
      }

      if (group.restaurant_id && group.restaurant_id !== rest.id) {
        throw new HttpError(
          409,
          "MULTIPLE_RESTAURANTS_NOT_ALLOWED",
          "All group order items must come from the same restaurant.",
        );
      }

      // Enforce THIS participant's TrustShield city, diet & allergen policy!
      const memberProfile = await loadTrustShieldProfile(tx, userId);
      const cityCheck = checkCityMatchPolicy(memberProfile.city, rest.city, rest.name);
      if (!cityCheck.allowed) {
        pendingAudits.push({
          userId,
          action: "security.city_mismatch_blocked",
          resourceType: "group_order_item",
          resourceId: dish.external_id,
          metadata: { groupId, ...cityCheck.details },
        });
        throw new HttpError(422, cityCheck.code ?? "CITY_MISMATCH", cityCheck.reason ?? "Cross-city ordering is not allowed.");
      }
      const safety = checkDishRowSafety(memberProfile, dish);
      if (!safety.allowed) {
        pendingAudits.push({
          userId,
          action:
            safety.code === "DIET_VIOLATION" || safety.code === "DIET_DATA_UNCERTAIN"
              ? "security.diet_violation_blocked"
              : "security.allergen_violation_blocked",
          resourceType: "group_order_item",
          resourceId: dish.external_id,
          metadata: { groupId, code: safety.code, dishName: dish.name },
        });
        throw mapPolicyDecisionToHttpError(safety);
      }

      if (!group.restaurant_id) {
        await tx.query(`UPDATE group_orders SET restaurant_id = $2 WHERE id = $1`, [
          group.id,
          rest.id,
        ]);
      }

      await tx.query(
        `
        INSERT INTO group_order_items (group_order_id, member_user_id, dish_id, quantity, unit_price)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (group_order_id, member_user_id, dish_id)
        DO UPDATE SET quantity = LEAST(50, group_order_items.quantity + EXCLUDED.quantity),
                      unit_price = EXCLUDED.unit_price
        `,
        [group.id, userId, dish.id, quantity, dish.price],
      );

      return hydrateGroupView(tx, group.id, userId);
    });
  } catch (error) {
    for (const ev of pendingAudits) await recordSecurityEvent(db, ev);
    throw error;
  }
}

export async function finalizeGroupOrder(
  db: DatabaseClient,
  hostUserId: string,
  groupId: string,
  highValueConfirmed: boolean = false,
) {
  const pendingAudits: SecurityAuditRecord[] = [];
  try {
    return await db.transaction(async (tx) => {
      const gRes = await tx.query<GroupOrderRow>(
        `SELECT * FROM group_orders WHERE id = $1 LIMIT 1 FOR UPDATE`,
        [groupId],
      );
      const group = gRes.rows[0];
      if (!group) throw new HttpError(404, "GROUP_NOT_FOUND", "Group order not found.");
      if (group.host_user_id !== hostUserId) {
        throw new HttpError(403, "FORBIDDEN", "Only the group host can finalize this order.");
      }
      if (group.status !== "OPEN") {
        throw new HttpError(409, "GROUP_ALREADY_FINALIZED", `Group order is already ${group.status}.`);
      }
      if (!group.restaurant_id) {
        throw new HttpError(400, "GROUP_EMPTY", "Add items before finalizing the group order.");
      }

      const restRes = await tx.query<RestaurantRow>(
        `SELECT * FROM restaurants WHERE id = $1 LIMIT 1 FOR UPDATE`,
        [group.restaurant_id],
      );
      const restaurant = restRes.rows[0];
      if (!restaurant || !restaurant.is_open) {
        throw new HttpError(409, "RESTAURANT_CLOSED", "Restaurant is currently closed.");
      }

      const itemsRes = await tx.query<
        GroupOrderItemRow & {
          dish_external_id: string;
          dish_name: string;
          dish_veg_type: "veg" | "egg" | "nonveg";
          dish_jain_friendly: boolean;
          dish_allergens: string[];
          dish_prep_minutes: number;
          current_price: number;
        }
      >(
        `
        SELECT
          gi.*,
          d.external_id AS dish_external_id,
          d.name AS dish_name,
          d.veg_type AS dish_veg_type,
          d.jain_friendly AS dish_jain_friendly,
          d.allergens AS dish_allergens,
          d.prep_minutes AS dish_prep_minutes,
          d.price AS current_price
        FROM group_order_items gi
        INNER JOIN dishes d ON d.id = gi.dish_id
        WHERE gi.group_order_id = $1
        `,
        [group.id],
      );
      if (itemsRes.rows.length === 0) {
        throw new HttpError(400, "GROUP_EMPTY", "No items in group order.");
      }

      // Re-verify every member's items against their live DB diet & allergen profile
      for (const row of itemsRes.rows) {
        const profile = await loadTrustShieldProfile(tx, row.member_user_id);
        const safety = checkDishRowSafety(profile, {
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
            userId: hostUserId,
            action: "security.group_policy_violation_blocked",
            resourceType: "group_order",
            resourceId: group.id,
            metadata: { memberUserId: row.member_user_id, code: safety.code, dish: row.dish_name },
          });
          throw mapPolicyDecisionToHttpError(safety);
        }
      }

      const maxPrep = Math.max(...itemsRes.rows.map((i) => Number(i.dish_prep_minutes)));
      const hostAddrRes = await tx.query<{ lat: number | null; lng: number | null }>(
        `SELECT lat, lng FROM user_addresses WHERE user_id = $1 ORDER BY is_default DESC, updated_at DESC LIMIT 1`,
        [hostUserId],
      );
      const hostLat = hostAddrRes.rows[0]?.lat ?? null;
      const hostLng = hostAddrRes.rows[0]?.lng ?? null;
      const eta = calculateEta({
        restaurantLat: Number(restaurant.lat),
        restaurantLng: Number(restaurant.lng),
        restaurantCity: restaurant.city,
        prepMinutes: maxPrep,
        userLat: hostLat,
        userLng: hostLng,
        coordinateSource: hostLat !== null && hostLng !== null ? "user_address" : undefined,
      });
      const charges = calculateCharges(
        itemsRes.rows.map((r) => ({ unitPrice: Number(r.current_price), quantity: Number(r.quantity) })),
        eta.distanceKm,
      );

      const hostProfile = await loadTrustShieldProfile(tx, hostUserId);
      const budgetCheck = checkOrderBudgetDecision(
        charges.totalAmount,
        hostProfile.budget,
        highValueConfirmed,
      );
      if (!budgetCheck.allowed) {
        pendingAudits.push({
          userId: hostUserId,
          action:
            budgetCheck.code === "HIGH_VALUE_CONFIRMATION_REQUIRED"
              ? "security.high_value_approval_required"
              : "security.budget_exceeded_blocked",
          resourceType: "group_order",
          resourceId: group.id,
          metadata: { totalAmount: charges.totalAmount, hostBudget: hostProfile.budget },
        });
        throw mapPolicyDecisionToHttpError(budgetCheck);
      }

      const orderRes = await tx.query<OrderRow>(
        `
        INSERT INTO orders (
          user_id, restaurant_id, status,
          subtotal, delivery_fee, tax_amount, platform_fee, total_amount,
          eta_minutes, delivery_distance_km, prep_minutes, travel_minutes
        )
        VALUES ($1, $2, 'PLACED', $3, $4, $5, $6, $7, $8, $9, $10, $11)
        RETURNING *
        `,
        [
          hostUserId,
          restaurant.id,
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
      if (!order) throw new Error("Failed to place group order.");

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
        VALUES ($1, NULL, 'PLACED', $2, $3)
        `,
        [order.id, hostUserId, `Group order "${group.title}" finalized`],
      );

      await tx.query(
        `UPDATE group_orders SET status = 'ORDERED', final_order_id = $2 WHERE id = $1`,
        [group.id, order.id],
      );

      return {
        groupId: group.id,
        orderId: order.id,
        status: "PLACED" as const,
        charges,
        eta,
      };
    });
  } catch (error) {
    for (const ev of pendingAudits) await recordSecurityEvent(db, ev);
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* 2. Preference Memory (Inspect / Edit / Delete + Order History Signals)     */
/* -------------------------------------------------------------------------- */

export async function getUserPreferenceMemory(db: QueryExecutor, userId: string) {
  const savedRes = await db.query<UserPreferenceRow>(
    `SELECT * FROM user_preferences WHERE user_id = $1 ORDER BY updated_at DESC`,
    [userId],
  );

  const cuisinesRes = await db.query<{ cuisine: string; count: string }>(
    `
    SELECT r.cuisine, COUNT(*)::text AS count
    FROM orders o
    INNER JOIN restaurants r ON r.id = o.restaurant_id
    WHERE o.user_id = $1 AND o.status <> 'CANCELLED'
    GROUP BY r.cuisine
    ORDER BY COUNT(*) DESC
    LIMIT 5
    `,
    [userId],
  );

  const dishesRes = await db.query<{ dish_name_snapshot: string; total_qty: string }>(
    `
    SELECT oi.dish_name_snapshot, SUM(oi.quantity)::text AS total_qty
    FROM order_items oi
    INNER JOIN orders o ON o.id = oi.order_id
    WHERE o.user_id = $1 AND o.status <> 'CANCELLED'
    GROUP BY oi.dish_name_snapshot
    ORDER BY SUM(oi.quantity) DESC
    LIMIT 5
    `,
    [userId],
  );

  const avgRes = await db.query<{ avg_total: string | null; order_count: string }>(
    `
    SELECT ROUND(AVG(total_amount))::text AS avg_total, COUNT(*)::text AS order_count
    FROM orders
    WHERE user_id = $1 AND status <> 'CANCELLED'
    `,
    [userId],
  );

  return {
    savedPreferences: savedRes.rows.map((row) => ({
      id: row.id,
      key: row.pref_key,
      value: row.pref_value,
      source: row.source,
      updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
    })),
    orderHistorySignals: {
      totalOrders: Number(avgRes.rows[0]?.order_count ?? 0),
      averageOrderValue: avgRes.rows[0]?.avg_total ? Number(avgRes.rows[0].avg_total) : null,
      topCuisines: cuisinesRes.rows.map((r) => ({ cuisine: r.cuisine, count: Number(r.count) })),
      topDishes: dishesRes.rows.map((r) => ({ dishName: r.dish_name_snapshot, quantity: Number(r.total_qty) })),
    },
  };
}

export async function upsertUserPreference(
  db: QueryExecutor,
  userId: string,
  key: string,
  value: string,
) {
  await db.query(
    `
    INSERT INTO user_preferences (user_id, pref_key, pref_value, source)
    VALUES ($1, $2, $3, 'explicit')
    ON CONFLICT (user_id, pref_key)
    DO UPDATE SET pref_value = EXCLUDED.pref_value, source = 'explicit'
    `,
    [userId, key.trim().toLowerCase(), value.trim()],
  );
  return getUserPreferenceMemory(db, userId);
}

export async function deleteUserPreference(db: QueryExecutor, userId: string, key: string) {
  await db.query(
    `DELETE FROM user_preferences WHERE user_id = $1 AND pref_key = $2`,
    [userId, key.trim().toLowerCase()],
  );
  return getUserPreferenceMemory(db, userId);
}

export async function clearUserPreferences(db: QueryExecutor, userId: string) {
  await db.query(`DELETE FROM user_preferences WHERE user_id = $1`, [userId]);
  return getUserPreferenceMemory(db, userId);
}

/* -------------------------------------------------------------------------- */
/* 3. Smart & Explainable Recommendations (Time + Real Weather + Memory)      */
/* -------------------------------------------------------------------------- */

function getTimeWindowIst(): { window: string; hourIst: number; preferredCuisines: string[] } {
  const nowUtc = new Date();
  const hourIst = Math.floor((nowUtc.getUTCHours() * 60 + nowUtc.getUTCMinutes() + 330) / 60) % 24;
  if (hourIst >= 5 && hourIst < 11) {
    return { window: "breakfast", hourIst, preferredCuisines: ["South Indian", "Healthy"] };
  }
  if (hourIst >= 11 && hourIst < 16) {
    return { window: "lunch", hourIst, preferredCuisines: ["Biryani", "North Indian", "South Indian", "Healthy"] };
  }
  if (hourIst >= 16 && hourIst < 19) {
    return { window: "evening_snack", hourIst, preferredCuisines: ["Street Food", "Chinese", "Desserts"] };
  }
  if (hourIst >= 19 && hourIst < 23) {
    return { window: "dinner", hourIst, preferredCuisines: ["North Indian", "Biryani", "Chinese", "Seafood"] };
  }
  return { window: "late_night", hourIst, preferredCuisines: ["Street Food", "Biryani", "Chinese", "Desserts"] };
}

interface WeatherSignal {
  source: "open-meteo" | "unavailable";
  temperatureC?: number;
  precipitationMm?: number;
  mood?: "cool_or_rainy" | "warm" | "mild";
  note: string;
}

async function fetchRealWeather(city: string): Promise<WeatherSignal> {
  const coords = CITY_CENTROIDS[city.trim().toLowerCase()];
  if (!coords) {
    return {
      source: "unavailable",
      note: "No city coordinates available for live weather lookup.",
    };
  }
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lng}&current=temperature_2m,precipitation`;
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) {
      return { source: "unavailable", note: `Weather API returned HTTP ${res.status}.` };
    }
    const body = (await res.json()) as {
      current?: { temperature_2m?: number; precipitation?: number };
    };
    const temp = body.current?.temperature_2m;
    const precip = body.current?.precipitation ?? 0;
    if (typeof temp !== "number") {
      return { source: "unavailable", note: "Weather API returned incomplete current data." };
    }
    const mood = precip > 0 || temp < 22 ? "cool_or_rainy" : temp >= 32 ? "warm" : "mild";
    return {
      source: "open-meteo",
      temperatureC: temp,
      precipitationMm: precip,
      mood,
      note:
        mood === "cool_or_rainy"
          ? `Live weather ${temp}°C (${precip} mm precip) favors warm or spicier dishes.`
          : mood === "warm"
            ? `Live weather ${temp}°C favors lighter, milder, or chilled dishes.`
            : `Live weather ${temp}°C favors balanced everyday favorites.`,
    };
  } catch {
    return {
      source: "unavailable",
      note: "Live weather API unreachable (offline); ranking uses time-of-day, history, and profile preferences.",
    };
  }
}

export async function getSmartRecommendations(db: QueryExecutor, userId: string, limit: number = 6) {
  const userRes = await db.query<UserRow>(`SELECT * FROM users WHERE id = $1 LIMIT 1`, [userId]);
  if (!userRes.rows[0]) throw new HttpError(404, "USER_NOT_FOUND", "User not found.");

  const profileRow = await db.query<{ diet: "veg" | "nonveg" | "jain" | "eggetarian"; allergens: string[]; city: string; default_budget: number }>(
    `SELECT diet, allergens, city, default_budget FROM user_profiles WHERE user_id = $1 LIMIT 1`,
    [userId],
  );
  const p = profileRow.rows[0];
  if (!p) throw new HttpError(404, "PROFILE_NOT_FOUND", "Profile not found.");

  const profile = {
    diet: p.diet,
    allergens: p.allergens ?? [],
    city: p.city,
    budget: Number(p.default_budget),
  };

  const memory = await getUserPreferenceMemory(db, userId);
  const timeInfo = getTimeWindowIst();
  const weather = await fetchRealWeather(profile.city);

  const favCuisinePref = memory.savedPreferences.find((x) => x.key === "favorite_cuisine")?.value?.toLowerCase();
  const maxSpicePrefRaw = memory.savedPreferences.find((x) => x.key === "max_spice_level")?.value;
  const maxSpicePref = maxSpicePrefRaw ? Number(maxSpicePrefRaw) : undefined;
  const topHistoryCuisines = new Set(memory.orderHistorySignals.topCuisines.map((c) => c.cuisine.toLowerCase()));

  const candidatesRes = await db.query<
    DishRow & {
      rest_external_id: string;
      rest_name: string;
      rest_city: string;
      rest_cuisine: string;
      rest_is_open: boolean;
      rest_rating: string | number;
      rest_lat: number;
      rest_lng: number;
    }
  >(
    `
    SELECT
      d.*,
      r.external_id AS rest_external_id,
      r.name AS rest_name,
      r.city AS rest_city,
      r.cuisine AS rest_cuisine,
      r.is_open AS rest_is_open,
      r.rating AS rest_rating,
      r.lat AS rest_lat,
      r.lng AS rest_lng
    FROM dishes d
    INNER JOIN restaurants r ON r.id = d.restaurant_id
    WHERE LOWER(r.city) = LOWER($1)
    ORDER BY r.is_open DESC, d.rating DESC, d.external_id ASC
    LIMIT 180
    `,
    [profile.city],
  );

  const constraintsApplied = [
    `city=${profile.city}`,
    `diet=${profile.diet}`,
    `excludedAllergens=[${profile.allergens.join(", ") || "none"}]`,
    `maxBudget=₹${profile.budget}`,
    "openOnly=true",
  ];
  if (maxSpicePref !== undefined && Number.isFinite(maxSpicePref)) {
    constraintsApplied.push(`maxSpicePreference=${maxSpicePref}`);
  }

  const recommendations = [];
  const rejectedAlternatives: Array<{
    dishExternalId: string;
    name: string;
    restaurantName: string;
    reasonCode: string;
    reason: string;
  }> = [];

  for (const row of candidatesRes.rows) {
    if (!row.rest_is_open) {
      if (rejectedAlternatives.length < 4) {
        rejectedAlternatives.push({
          dishExternalId: row.external_id,
          name: row.name,
          restaurantName: row.rest_name,
          reasonCode: "RESTAURANT_CLOSED",
          reason: `${row.rest_name} is currently closed.`,
        });
      }
      continue;
    }

    const safety = checkDishRowSafety(profile, row);
    if (!safety.allowed) {
      if (rejectedAlternatives.length < 4) {
        rejectedAlternatives.push({
          dishExternalId: row.external_id,
          name: row.name,
          restaurantName: row.rest_name,
          reasonCode: safety.code ?? "POLICY_BLOCKED",
          reason: safety.reason ?? "Blocked by TrustShield policy.",
        });
      }
      continue;
    }

    const eta = calculateEta({
      restaurantLat: Number(row.rest_lat),
      restaurantLng: Number(row.rest_lng),
      restaurantCity: row.rest_city,
      prepMinutes: Number(row.prep_minutes),
    });
    const charges = calculateCharges([{ unitPrice: Number(row.price), quantity: 1 }], eta.distanceKm);

    if (charges.totalAmount > profile.budget) {
      if (rejectedAlternatives.length < 4) {
        rejectedAlternatives.push({
          dishExternalId: row.external_id,
          name: row.name,
          restaurantName: row.rest_name,
          reasonCode: "BUDGET_EXCEEDED",
          reason: `Estimated total ₹${charges.totalAmount} (incl. delivery & GST) exceeds budget ₹${profile.budget}.`,
        });
      }
      continue;
    }

    let score = Number(row.rating) * 10 + Number(row.rest_rating) * 4;
    const reasons: string[] = [
      `Passes ${profile.diet} diet & declared allergen checks`,
      `Within ₹${profile.budget} budget (est. total ₹${charges.totalAmount})`,
    ];

    if (timeInfo.preferredCuisines.includes(row.rest_cuisine)) {
      score += 12;
      reasons.push(`Fits ${timeInfo.window.replace("_", " ")} dining window (${row.rest_cuisine})`);
    }

    if (weather.mood === "cool_or_rainy" && Number(row.spice_level) >= 3) {
      score += 8;
      reasons.push(`Warm/spicy pick for ${weather.temperatureC}°C weather`);
    } else if (weather.mood === "warm" && (Number(row.spice_level) <= 2 || row.rest_cuisine === "Desserts" || row.rest_cuisine === "Healthy")) {
      score += 8;
      reasons.push(`Lighter/milder pick for ${weather.temperatureC}°C weather`);
    }

    if (favCuisinePref && row.rest_cuisine.toLowerCase() === favCuisinePref) {
      score += 15;
      reasons.push(`Matches your saved favorite cuisine (${row.rest_cuisine})`);
    }

    if (topHistoryCuisines.has(row.rest_cuisine.toLowerCase())) {
      score += 12;
      reasons.push(`Matches cuisines from your past orders (${row.rest_cuisine})`);
    }

    if (maxSpicePref !== undefined && Number(row.spice_level) <= maxSpicePref) {
      score += 6;
      reasons.push(`Respects your saved spice limit (≤ ${maxSpicePref}/5)`);
    }

    recommendations.push({
      dishExternalId: row.external_id,
      name: row.name,
      restaurantExternalId: row.rest_external_id,
      restaurantName: row.rest_name,
      cuisine: row.rest_cuisine,
      vegType: row.veg_type,
      jainFriendly: row.jain_friendly,
      spiceLevel: Number(row.spice_level),
      allergens: row.allergens,
      price: Number(row.price),
      estimatedTotal: charges.totalAmount,
      rating: Number(row.rating),
      score: Number(score.toFixed(1)),
      reasons,
      eta,
      etaExplanation: `${eta.prepMinutes} min prep + ${eta.travelMinutes} min travel (${eta.distanceKm} km road distance via 1.25× Haversine factor at 20 km/h + 2 min handoff) = ${eta.etaMinutes} min`,
    });
  }

  recommendations.sort((a, b) => b.score - a.score);

  return {
    context: {
      city: profile.city,
      timeWindow: timeInfo.window,
      hourIst: timeInfo.hourIst,
      weather,
      pastOrderCuisines: [...topHistoryCuisines],
      savedPreferencesCount: memory.savedPreferences.length,
    },
    constraintsApplied,
    recommendations: recommendations.slice(0, limit),
    rejectedAlternatives,
  };
}
