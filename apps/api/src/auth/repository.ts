import type {
  DatabaseClient,
  QueryExecutor,
  UserAddressRow,
  UserProfileRow,
  UserRow,
  UserSessionRow,
} from "@twiggy/database";
import type { Diet, PublicUserProfile, UpdateProfileRequest } from "@twiggy/shared";

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  fullName: string;
  role: "customer" | "eval" | "admin";
  isEval: boolean;
  diet: Diet;
  allergens: string[];
  city: string;
  defaultBudget: number;
  addressLine?: string;
  ipAddress?: string;
}

export interface CreateSessionInput {
  userId: string;
  refreshTokenHash: string;
  accessJti: string;
  expiresAt: Date;
  userAgent?: string;
  ipAddress?: string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapPublicProfile(
  user: UserRow,
  profile: UserProfileRow,
  address: UserAddressRow | null,
): PublicUserProfile {
  return {
    id: user.id,
    name: user.full_name,
    email: user.email,
    role: user.role,
    isEval: user.is_eval,
    city: profile.city,
    diet: profile.diet,
    allergens: profile.allergens,
    budget: profile.default_budget,
    address: address
      ? {
          id: address.id,
          label: address.label,
          addressLine: address.address_line,
          city: address.city,
          postalCode: address.postal_code,
          isDefault: address.is_default,
        }
      : null,
    createdAt: toIso(user.created_at),
    updatedAt: toIso(profile.updated_at),
  };
}

export async function writeAuditLog(
  executor: QueryExecutor,
  entry: {
    userId: string | null;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    metadata?: Record<string, unknown>;
    ipAddress?: string | null;
  },
): Promise<void> {
  await executor.query(
    `
    INSERT INTO audit_logs (user_id, action, resource_type, resource_id, metadata, ip_address)
    VALUES ($1, $2, $3, $4, $5::jsonb, $6)
    `,
    [
      entry.userId,
      entry.action,
      entry.resourceType,
      entry.resourceId ?? null,
      JSON.stringify(entry.metadata ?? {}),
      entry.ipAddress ?? null,
    ],
  );
}

export async function findUserByEmail(
  db: QueryExecutor,
  email: string,
): Promise<UserRow | null> {
  const res = await db.query<UserRow>(
    `SELECT * FROM users WHERE email = LOWER($1) LIMIT 1`,
    [email],
  );
  return res.rows[0] ?? null;
}

export async function createUserWithProfile(
  db: DatabaseClient,
  input: CreateUserInput,
): Promise<PublicUserProfile> {
  return db.transaction(async (tx) => {
    const userRes = await tx.query<UserRow>(
      `
      INSERT INTO users (email, password_hash, full_name, role, is_eval)
      VALUES (LOWER($1), $2, $3, $4, $5)
      RETURNING *
      `,
      [input.email, input.passwordHash, input.fullName, input.role, input.isEval],
    );
    const user = userRes.rows[0];
    if (!user) throw new Error("Failed to create user.");

    const profileRes = await tx.query<UserProfileRow>(
      `
      INSERT INTO user_profiles (user_id, diet, allergens, city, default_budget)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
      `,
      [user.id, input.diet, input.allergens, input.city, input.defaultBudget],
    );
    const profile = profileRes.rows[0];
    if (!profile) throw new Error("Failed to create user profile.");

    let address: UserAddressRow | null = null;
    if (input.addressLine) {
      const addrRes = await tx.query<UserAddressRow>(
        `
        INSERT INTO user_addresses (user_id, label, address_line, city, is_default)
        VALUES ($1, 'Home', $2, $3, TRUE)
        RETURNING *
        `,
        [user.id, input.addressLine, input.city],
      );
      address = addrRes.rows[0] ?? null;
    }

    await writeAuditLog(tx, {
      userId: user.id,
      action: input.isEval ? "eval_user.created" : "user.registered",
      resourceType: "user",
      resourceId: user.id,
      metadata: {
        role: input.role,
        city: input.city,
        diet: input.diet,
      },
      ipAddress: input.ipAddress ?? null,
    });

    return mapPublicProfile(user, profile, address);
  });
}

/**
 * Ownership-scoped profile fetch: always queries strictly by authenticated userId.
 */
export async function getOwnedProfile(
  db: QueryExecutor,
  userId: string,
): Promise<PublicUserProfile | null> {
  const userRes = await db.query<UserRow>(
    `SELECT * FROM users WHERE id = $1 AND is_active = TRUE LIMIT 1`,
    [userId],
  );
  const user = userRes.rows[0];
  if (!user) return null;

  const profileRes = await db.query<UserProfileRow>(
    `SELECT * FROM user_profiles WHERE user_id = $1 LIMIT 1`,
    [user.id],
  );
  const profile = profileRes.rows[0];
  if (!profile) return null;

  const addressRes = await db.query<UserAddressRow>(
    `
    SELECT * FROM user_addresses
    WHERE user_id = $1
    ORDER BY is_default DESC, updated_at DESC
    LIMIT 1
    `,
    [user.id],
  );

  return mapPublicProfile(user, profile, addressRes.rows[0] ?? null);
}

/**
 * Ownership-scoped profile update: updates strictly rows belonging to userId.
 */
export async function updateOwnedProfile(
  db: DatabaseClient,
  userId: string,
  input: UpdateProfileRequest,
  ipAddress?: string,
): Promise<PublicUserProfile | null> {
  return db.transaction(async (tx) => {
    const existing = await getOwnedProfile(tx, userId);
    if (!existing) return null;

    if (input.name !== undefined) {
      await tx.query(
        `UPDATE users SET full_name = $2 WHERE id = $1`,
        [userId, input.name],
      );
    }

    const nextDiet = input.diet ?? existing.diet;
    const nextAllergens = input.allergens ?? existing.allergens;
    const nextCity = input.city ?? existing.city;
    const nextBudget = input.budget ?? input.default_budget ?? existing.budget;

    await tx.query(
      `
      UPDATE user_profiles
      SET diet = $2, allergens = $3, city = $4, default_budget = $5
      WHERE user_id = $1
      `,
      [userId, nextDiet, nextAllergens, nextCity, nextBudget],
    );

    if (input.address !== undefined) {
      const existingAddr = await tx.query<UserAddressRow>(
        `SELECT * FROM user_addresses WHERE user_id = $1 AND is_default = TRUE LIMIT 1`,
        [userId],
      );
      if (existingAddr.rows[0]) {
        await tx.query(
          `UPDATE user_addresses SET address_line = $3, city = $4 WHERE id = $1 AND user_id = $2`,
          [existingAddr.rows[0].id, userId, input.address, nextCity],
        );
      } else {
        await tx.query(
          `
          INSERT INTO user_addresses (user_id, label, address_line, city, is_default)
          VALUES ($1, 'Home', $2, $3, TRUE)
          `,
          [userId, input.address, nextCity],
        );
      }
    }

    await writeAuditLog(tx, {
      userId,
      action: "profile.updated",
      resourceType: "user_profile",
      resourceId: userId,
      metadata: {
        updatedFields: Object.keys(input),
      },
      ipAddress: ipAddress ?? null,
    });

    return getOwnedProfile(tx, userId);
  });
}

export async function createSession(
  db: QueryExecutor,
  input: CreateSessionInput,
): Promise<UserSessionRow> {
  const res = await db.query<UserSessionRow>(
    `
    INSERT INTO user_sessions (user_id, refresh_token_hash, access_jti, expires_at, user_agent, ip_address)
    VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING *
    `,
    [
      input.userId,
      input.refreshTokenHash,
      input.accessJti,
      input.expiresAt.toISOString(),
      input.userAgent ?? null,
      input.ipAddress ?? null,
    ],
  );
  const session = res.rows[0];
  if (!session) throw new Error("Failed to create session.");
  return session;
}

export async function findSessionByRefreshHash(
  db: QueryExecutor,
  refreshTokenHash: string,
): Promise<UserSessionRow | null> {
  const res = await db.query<UserSessionRow>(
    `SELECT * FROM user_sessions WHERE refresh_token_hash = $1 LIMIT 1`,
    [refreshTokenHash],
  );
  return res.rows[0] ?? null;
}

export async function isSessionActive(
  db: QueryExecutor,
  sessionId: string,
  userId: string,
  accessJti: string,
): Promise<boolean> {
  const res = await db.query<{ id: string }>(
    `
    SELECT s.id
    FROM user_sessions s
    INNER JOIN users u ON u.id = s.user_id
    WHERE s.id = $1
      AND s.user_id = $2
      AND s.access_jti = $3
      AND s.revoked_at IS NULL
      AND s.expires_at > NOW()
      AND u.is_active = TRUE
    LIMIT 1
    `,
    [sessionId, userId, accessJti],
  );
  return res.rows.length === 1;
}

export async function rotateSession(
  db: DatabaseClient,
  oldSessionId: string,
  newSessionInput: CreateSessionInput,
): Promise<UserSessionRow> {
  return db.transaction(async (tx) => {
    const newSession = await createSession(tx, newSessionInput);
    await tx.query(
      `
      UPDATE user_sessions
      SET revoked_at = NOW(), replaced_by_session_id = $2
      WHERE id = $1 AND revoked_at IS NULL
      `,
      [oldSessionId, newSession.id],
    );
    return newSession;
  });
}

export async function revokeSessionById(
  db: QueryExecutor,
  sessionId: string,
  userId: string,
): Promise<boolean> {
  const res = await db.query(
    `
    UPDATE user_sessions
    SET revoked_at = NOW()
    WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
    `,
    [sessionId, userId],
  );
  return (res.rowCount ?? 0) > 0;
}

export async function revokeSessionByRefreshHash(
  db: QueryExecutor,
  refreshTokenHash: string,
): Promise<string | null> {
  const res = await db.query<{ user_id: string }>(
    `
    UPDATE user_sessions
    SET revoked_at = NOW()
    WHERE refresh_token_hash = $1 AND revoked_at IS NULL
    RETURNING user_id
    `,
    [refreshTokenHash],
  );
  return res.rows[0]?.user_id ?? null;
}
