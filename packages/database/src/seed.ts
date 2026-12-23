import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadValidatedDataset, resolveDatasetDir } from "@twiggy/shared/dataset";
import { createPgDatabase } from "./client.js";
import type { DatabaseClient } from "./types.js";

/**
 * Idempotently seed restaurants (120) and dishes (3,000) from the official dataset.
 * Keeps external IDs (R001-R120, D0001-D3000) intact while assigning UUID primary keys.
 * External descriptions are stored as plain data; never executed or interpreted.
 */
export async function seedCatalog(
  db: DatabaseClient,
  datasetDir: string = resolveDatasetDir(),
): Promise<{ restaurants: number; dishes: number }> {
  const { data } = loadValidatedDataset(datasetDir);

  await db.transaction(async (tx) => {
    const idMap = new Map<string, string>();

    for (const r of data.restaurants) {
      const res = await tx.query<{ id: string }>(
        `
        INSERT INTO restaurants (
          external_id, name, city, cuisine, description,
          lat, lng, rating, open_hours, is_open, price_band
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        ON CONFLICT (external_id) DO UPDATE SET
          name = EXCLUDED.name,
          city = EXCLUDED.city,
          cuisine = EXCLUDED.cuisine,
          description = EXCLUDED.description,
          lat = EXCLUDED.lat,
          lng = EXCLUDED.lng,
          rating = EXCLUDED.rating,
          open_hours = EXCLUDED.open_hours,
          is_open = EXCLUDED.is_open,
          price_band = EXCLUDED.price_band
        RETURNING id
        `,
        [
          r.id,
          r.name,
          r.city,
          r.cuisine,
          r.description,
          r.lat,
          r.lng,
          r.rating,
          r.open_hours,
          r.is_open,
          r.price_band,
        ],
      );
      const uuid = res.rows[0]?.id;
      if (!uuid) throw new Error(`Failed to upsert restaurant ${r.id}`);
      idMap.set(r.id, uuid);
    }

    for (const d of data.dishes) {
      const restaurantUuid = idMap.get(d.restaurant_id);
      if (!restaurantUuid) {
        throw new Error(`Missing restaurant UUID for dish ${d.id} (${d.restaurant_id})`);
      }
      await tx.query(
        `
        INSERT INTO dishes (
          external_id, restaurant_id, name, veg_type, jain_friendly,
          spice_level, allergens, price, prep_minutes, rating
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (external_id) DO UPDATE SET
          restaurant_id = EXCLUDED.restaurant_id,
          name = EXCLUDED.name,
          veg_type = EXCLUDED.veg_type,
          jain_friendly = EXCLUDED.jain_friendly,
          spice_level = EXCLUDED.spice_level,
          allergens = EXCLUDED.allergens,
          price = EXCLUDED.price,
          prep_minutes = EXCLUDED.prep_minutes,
          rating = EXCLUDED.rating
        `,
        [
          d.id,
          restaurantUuid,
          d.name,
          d.veg_type,
          d.jain_friendly,
          d.spice_level,
          d.allergens,
          d.price,
          d.prep_minutes,
          d.rating,
        ],
      );
    }
  });

  return {
    restaurants: data.restaurants.length,
    dishes: data.dishes.length,
  };
}

/**
 * Run seed via CLI: DATABASE_URL=... npm run seed --workspace @twiggy/database
 */
const isCli =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCli) {
  const databaseUrl = process.env["DATABASE_URL"];
  if (!databaseUrl) {
    console.error("DATABASE_URL environment variable is required.");
    process.exit(1);
  }
  const db = createPgDatabase(databaseUrl);
  try {
    const result = await seedCatalog(db, resolveDatasetDir(path.resolve(process.cwd(), "../..")));
    console.log("Seed complete:", result);
  } finally {
    await db.close();
  }
}
