import type {
  AgentConversationRow,
  AgentMessageRow,
  DatabaseClient,
  QueryExecutor,
} from "@twiggy/database";
import type {
  ActivePreferencesContext,
  AgentContextView,
  AgentConversationView,
  AgentIntent,
  AgentMessageView,
  DiscussedDishContext,
  DishView,
  OrderView,
  PendingConfirmationContext,
  RestaurantView,
  ToolTrace,
} from "@twiggy/shared";
import { HttpError } from "../commerce/errors.js";

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function asObject<T extends object>(value: unknown): T {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as T)
    : ({} as T);
}

export interface StoredConversationContext {
  selectedRestaurant: { externalId: string; name: string; city?: string } | null;
  discussedDishes: DiscussedDishContext[];
  lastRecommendations: DiscussedDishContext[];
  activePreferences: ActivePreferencesContext;
  pendingConfirmation: PendingConfirmationContext | null;
}

export function extractStoredContext(row: AgentConversationRow): StoredConversationContext {
  const pendingRaw = row.pending_confirmation as PendingConfirmationContext | null;
  const expired =
    row.pending_confirmation_expires_at !== null &&
    new Date(row.pending_confirmation_expires_at).getTime() <= Date.now();

  return {
    selectedRestaurant:
      row.selected_restaurant_id && row.selected_restaurant_name
        ? {
            externalId: row.selected_restaurant_id,
            name: row.selected_restaurant_name,
            city: row.selected_restaurant_city ?? undefined,
          }
        : null,
    discussedDishes: asArray<DiscussedDishContext>(row.discussed_dishes),
    lastRecommendations: asArray<DiscussedDishContext>(row.last_recommendations),
    activePreferences: asObject<ActivePreferencesContext>(row.active_preferences),
    pendingConfirmation: pendingRaw && !expired ? pendingRaw : null,
  };
}

/**
 * Redacts internal confirmationId before returning conversation context over GET APIs.
 */
export function toPublicContextView(ctx: StoredConversationContext): AgentContextView {
  let pendingPublic: AgentContextView["pendingConfirmation"] = null;
  if (ctx.pendingConfirmation) {
    const { confirmationId: _secret, ...rest } = ctx.pendingConfirmation;
    pendingPublic = rest;
  }

  return {
    selectedRestaurant: ctx.selectedRestaurant,
    discussedDishes: ctx.discussedDishes,
    lastRecommendations: ctx.lastRecommendations,
    activePreferences: ctx.activePreferences,
    pendingConfirmation: pendingPublic,
  };
}

function mapMessage(row: AgentMessageRow): AgentMessageView {
  const meta =
    row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
      ? (row.metadata as Record<string, unknown>)
      : {};
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    intent: (row.intent as AgentIntent | null) ?? null,
    toolTraces: Array.isArray(row.tool_traces) ? (row.tool_traces as ToolTrace[]) : null,
    dishes: Array.isArray(meta["dishes"]) ? (meta["dishes"] as DishView[]) : undefined,
    restaurants: Array.isArray(meta["restaurants"])
      ? (meta["restaurants"] as RestaurantView[])
      : undefined,
    order:
      meta["order"] && typeof meta["order"] === "object"
        ? (meta["order"] as OrderView)
        : undefined,
    createdAt: toIso(row.created_at),
  };
}

export async function createConversation(
  db: QueryExecutor,
  userId: string,
  title?: string,
): Promise<AgentConversationRow> {
  const res = await db.query<AgentConversationRow>(
    `
    INSERT INTO agent_conversations (user_id, title)
    VALUES ($1, $2)
    RETURNING *
    `,
    [userId, title ?? null],
  );
  const row = res.rows[0];
  if (!row) throw new Error("Failed to create conversation.");
  return row;
}

export async function loadOwnedConversationRow(
  db: QueryExecutor,
  userId: string,
  conversationId: string,
): Promise<AgentConversationRow> {
  const res = await db.query<AgentConversationRow>(
    `SELECT * FROM agent_conversations WHERE id = $1 LIMIT 1`,
    [conversationId],
  );
  const row = res.rows[0];
  if (!row) {
    throw new HttpError(404, "CONVERSATION_NOT_FOUND", "Conversation not found.");
  }
  if (row.user_id !== userId) {
    throw new HttpError(403, "FORBIDDEN", "You do not have access to this conversation.");
  }
  return row;
}

export async function listOwnedConversations(
  db: QueryExecutor,
  userId: string,
): Promise<
  Array<{
    id: string;
    title: string | null;
    selectedRestaurant: AgentContextView["selectedRestaurant"];
    hasPendingConfirmation: boolean;
    createdAt: string;
    updatedAt: string;
  }>
> {
  const res = await db.query<AgentConversationRow>(
    `
    SELECT * FROM agent_conversations
    WHERE user_id = $1
    ORDER BY updated_at DESC
    LIMIT 50
    `,
    [userId],
  );
  return res.rows.map((row) => {
    const ctx = extractStoredContext(row);
    return {
      id: row.id,
      title: row.title,
      selectedRestaurant: ctx.selectedRestaurant,
      hasPendingConfirmation: ctx.pendingConfirmation !== null,
      createdAt: toIso(row.created_at),
      updatedAt: toIso(row.updated_at),
    };
  });
}

export async function getOwnedConversationView(
  db: QueryExecutor,
  userId: string,
  conversationId: string,
): Promise<AgentConversationView> {
  const row = await loadOwnedConversationRow(db, userId, conversationId);
  const msgRes = await db.query<AgentMessageRow>(
    `
    SELECT * FROM agent_messages
    WHERE conversation_id = $1 AND user_id = $2
    ORDER BY created_at ASC
    LIMIT 100
    `,
    [row.id, userId],
  );

  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    context: toPublicContextView(extractStoredContext(row)),
    messages: msgRes.rows.map(mapMessage),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function deleteOwnedConversation(
  db: QueryExecutor,
  userId: string,
  conversationId: string,
): Promise<void> {
  await loadOwnedConversationRow(db, userId, conversationId);
  await db.query(`DELETE FROM agent_conversations WHERE id = $1 AND user_id = $2`, [
    conversationId,
    userId,
  ]);
}

export async function appendAgentMessage(
  db: QueryExecutor,
  entry: {
    conversationId: string;
    userId: string;
    role: "user" | "assistant" | "tool";
    content: string;
    intent?: AgentIntent | null;
    toolTraces?: ToolTrace[] | null;
    metadata?: Record<string, unknown>;
  },
): Promise<AgentMessageRow> {
  const res = await db.query<AgentMessageRow>(
    `
    INSERT INTO agent_messages (conversation_id, user_id, role, content, intent, tool_traces, metadata)
    VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)
    RETURNING *
    `,
    [
      entry.conversationId,
      entry.userId,
      entry.role,
      entry.content,
      entry.intent ?? null,
      entry.toolTraces ? JSON.stringify(entry.toolTraces) : null,
      JSON.stringify(entry.metadata ?? {}),
    ],
  );
  const row = res.rows[0];
  if (!row) throw new Error("Failed to save message.");
  return row;
}

export async function saveConversationContext(
  db: DatabaseClient,
  userId: string,
  conversationId: string,
  context: StoredConversationContext,
  title?: string | null,
): Promise<void> {
  const expiresAt = context.pendingConfirmation?.expiresAt ?? null;
  await db.query(
    `
    UPDATE agent_conversations
    SET
      title = COALESCE(title, $3),
      selected_restaurant_id = $4,
      selected_restaurant_name = $5,
      selected_restaurant_city = $6,
      discussed_dishes = $7::jsonb,
      last_recommendations = $8::jsonb,
      active_preferences = $9::jsonb,
      pending_confirmation = $10::jsonb,
      pending_confirmation_expires_at = $11
    WHERE id = $1 AND user_id = $2
    `,
    [
      conversationId,
      userId,
      title ?? null,
      context.selectedRestaurant?.externalId ?? null,
      context.selectedRestaurant?.name ?? null,
      context.selectedRestaurant?.city ?? null,
      JSON.stringify(context.discussedDishes.slice(-30)),
      JSON.stringify(context.lastRecommendations.slice(-15)),
      JSON.stringify(context.activePreferences),
      context.pendingConfirmation ? JSON.stringify(context.pendingConfirmation) : null,
      expiresAt,
    ],
  );
}
