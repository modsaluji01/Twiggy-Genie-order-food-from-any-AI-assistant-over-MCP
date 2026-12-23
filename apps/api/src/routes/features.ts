import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { DatabaseClient } from "@twiggy/database";
import type { AppConfig } from "../config.js";
import { createAuthMiddleware } from "../auth/middleware.js";
import { HttpError } from "../commerce/errors.js";
import {
  addGroupOrderItem,
  clearUserPreferences,
  createGroupOrder,
  deleteUserPreference,
  finalizeGroupOrder,
  getGroupOrderDetail,
  getSmartRecommendations,
  getUserPreferenceMemory,
  joinGroupOrder,
  listUserGroupOrders,
  upsertUserPreference,
} from "../commerce/features.js";

const UUID_PARAM = z.object({ id: z.string().uuid() });
const KEY_PARAM = z.object({ key: z.string().trim().min(1).max(64) });
const CREATE_GROUP_BODY = z.object({ title: z.string().trim().min(1).max(100) });
const JOIN_GROUP_BODY = z.object({ inviteCode: z.string().trim().min(4).max(32) });
const ADD_GROUP_ITEM_BODY = z.object({
  dishId: z.string().trim().min(1).max(64),
  quantity: z.number().int().min(1).max(50).default(1),
});
const FINALIZE_GROUP_BODY = z.object({
  highValueConfirmed: z.boolean().optional().default(false),
});
const UPSERT_PREF_BODY = z.object({
  key: z.string().trim().min(1).max(64),
  value: z.string().trim().min(1).max(240),
});

function requireUserId(request: FastifyRequest, reply: FastifyReply): string | null {
  const id = request.auth?.userId;
  if (!id) {
    void reply.code(401).send({ error: "Unauthorized", message: "Authentication required." });
    return null;
  }
  return id;
}

export async function registerFeatureRoutes(
  app: FastifyInstance,
  db: DatabaseClient,
  config: AppConfig,
): Promise<void> {
  const requireAuth = createAuthMiddleware(db, config);

  /* -------------------------- Group Ordering -------------------------- */
  app.post("/api/groups", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const body = CREATE_GROUP_BODY.safeParse(request.body);
    if (!body.success) throw new HttpError(400, "VALIDATION_ERROR", "Group title is required.");
    const group = await createGroupOrder(db, userId, body.data.title);
    return reply.code(201).send({ group });
  });

  app.get("/api/groups", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const groups = await listUserGroupOrders(db, userId);
    return reply.code(200).send({ groups });
  });

  app.post("/api/groups/join", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const body = JOIN_GROUP_BODY.safeParse(request.body);
    if (!body.success) throw new HttpError(400, "VALIDATION_ERROR", "Valid inviteCode is required.");
    const group = await joinGroupOrder(db, userId, body.data.inviteCode);
    return reply.code(200).send({ group });
  });

  app.get("/api/groups/:id", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const params = UUID_PARAM.safeParse(request.params);
    if (!params.success) throw new HttpError(400, "VALIDATION_ERROR", "Valid group UUID is required.");
    const group = await getGroupOrderDetail(db, userId, params.data.id);
    return reply.code(200).send({ group });
  });

  app.post("/api/groups/:id/items", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const params = UUID_PARAM.safeParse(request.params);
    if (!params.success) throw new HttpError(400, "VALIDATION_ERROR", "Valid group UUID is required.");
    const body = ADD_GROUP_ITEM_BODY.safeParse(request.body);
    if (!body.success) throw new HttpError(400, "VALIDATION_ERROR", "Valid dishId and quantity required.");
    const group = await addGroupOrderItem(db, userId, params.data.id, body.data.dishId, body.data.quantity);
    return reply.code(201).send({ group });
  });

  app.post("/api/groups/:id/finalize", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const params = UUID_PARAM.safeParse(request.params);
    if (!params.success) throw new HttpError(400, "VALIDATION_ERROR", "Valid group UUID is required.");
    const body = FINALIZE_GROUP_BODY.safeParse(request.body ?? {});
    const result = await finalizeGroupOrder(
      db,
      userId,
      params.data.id,
      body.success ? body.data.highValueConfirmed : false,
    );
    return reply.code(201).send(result);
  });

  /* ------------------------ Preference Memory ------------------------- */
  app.get("/api/preferences", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const data = await getUserPreferenceMemory(db, userId);
    return reply.code(200).send(data);
  });

  app.put("/api/preferences", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const body = UPSERT_PREF_BODY.safeParse(request.body);
    if (!body.success) throw new HttpError(400, "VALIDATION_ERROR", "key and value are required.");
    const data = await upsertUserPreference(db, userId, body.data.key, body.data.value);
    return reply.code(200).send(data);
  });

  app.delete("/api/preferences/:key", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const params = KEY_PARAM.safeParse(request.params);
    if (!params.success) throw new HttpError(400, "VALIDATION_ERROR", "Preference key is required.");
    const data = await deleteUserPreference(db, userId, params.data.key);
    return reply.code(200).send(data);
  });

  app.delete("/api/preferences", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const data = await clearUserPreferences(db, userId);
    return reply.code(200).send(data);
  });

  /* ----------------- Smart Explainable Recommendations ---------------- */
  app.get("/api/recommendations", { preHandler: [requireAuth] }, async (request, reply) => {
    const userId = requireUserId(request, reply);
    if (!userId) return;
    const limitParam = Number((request.query as { limit?: string })?.limit ?? 6);
    const limit = Number.isInteger(limitParam) && limitParam >= 1 && limitParam <= 20 ? limitParam : 6;
    const recs = await getSmartRecommendations(db, userId, limit);
    return reply.code(200).send(recs);
  });
}
