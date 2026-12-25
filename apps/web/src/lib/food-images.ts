import { getBaseDishSlug } from "@twiggy/shared";

/**
 * Canonical local image mapping for official Twiggy Genie dishes & cuisines.
 * Variant suffixes ((Combo), (Large), (Regular), (Special)) intentionally resolve
 * to the exact same dish photograph so consistency is guaranteed across every page.
 *
 * Only files verified to exist under apps/web/public/images/ are listed here
 * to guarantee zero 404s and zero misleading cross-dish reuse.
 */
export const AVAILABLE_DISH_IMAGE_SLUGS = new Set<string>([
  "aloo-paratha",
  "bhel-puri",
  "butter-chicken",
  "chettinad-chicken",
  "chicken-kathi-roll",
  "chilli-paneer",
  "chocolate-brownie",
  "chole-bhature",
  "crab-masala",
  "dabeli",
  "dal-makhani",
  "egg-biryani",
  "egg-fried-rice",
  "fish-fry",
  "fruit-custard",
  "grilled-chicken-bowl",
  "gulab-jamun",
  "hyderabadi-chicken-biryani",
  "idli-sambar",
  "jeera-rice",
  "kadai-paneer",
  "kung-pao-chicken",
  "lemon-rice",
  "masala-dosa",
  "medu-vada",
  "millet-khichdi",
  "mutton-biryani",
  "mysore-masala-dosa",
  "paneer-biryani",
  "paneer-butter-masala",
  "paneer-tikka-salad",
  "pani-puri",
  "pav-bhaji",
  "peanut-chikki",
  "prawn-curry",
  "quinoa-salad",
  "rasmalai",
  "rava-upma",
  "rogan-josh",
  "schezwan-fried-rice",
  "sprouts-chaat",
  "vada-pav",
  "veg-dum-biryani",
  "veg-hakka-noodles",
  "veg-manchurian",
  "veg-thali-coastal",
]);

/**
 * All 8 cuisine photo pools backed strictly by distinct verified studio dish
 * photographs belonging to that exact cuisine (never maps unrelated cuisines).
 */
export const CUISINE_IMAGE_POOLS: Readonly<Record<string, readonly string[]>> = {
  "north-indian": [
    "/images/dishes/butter-chicken.jpg",
    "/images/dishes/dal-makhani.jpg",
    "/images/dishes/paneer-butter-masala.jpg",
    "/images/dishes/kadai-paneer.jpg",
    "/images/dishes/rogan-josh.jpg",
    "/images/dishes/jeera-rice.jpg",
    "/images/dishes/aloo-paratha.jpg",
    "/images/dishes/chole-bhature.jpg",
  ],
  "south-indian": [
    "/images/dishes/mysore-masala-dosa.jpg",
    "/images/dishes/masala-dosa.jpg",
    "/images/dishes/idli-sambar.jpg",
    "/images/dishes/medu-vada.jpg",
    "/images/dishes/chettinad-chicken.jpg",
    "/images/dishes/rava-upma.jpg",
    "/images/dishes/lemon-rice.jpg",
  ],
  "biryani": [
    "/images/dishes/hyderabadi-chicken-biryani.jpg",
    "/images/dishes/mutton-biryani.jpg",
    "/images/dishes/paneer-biryani.jpg",
    "/images/dishes/egg-biryani.jpg",
    "/images/dishes/veg-dum-biryani.jpg",
  ],
  "seafood": [
    "/images/dishes/prawn-curry.jpg",
    "/images/dishes/crab-masala.jpg",
    "/images/dishes/fish-fry.jpg",
    "/images/dishes/veg-thali-coastal.jpg",
  ],
  "desserts": [
    "/images/dishes/gulab-jamun.jpg",
    "/images/dishes/rasmalai.jpg",
    "/images/dishes/chocolate-brownie.jpg",
    "/images/dishes/fruit-custard.jpg",
    "/images/dishes/peanut-chikki.jpg",
  ],
  "healthy": [
    "/images/dishes/paneer-tikka-salad.jpg",
    "/images/dishes/grilled-chicken-bowl.jpg",
    "/images/dishes/sprouts-chaat.jpg",
    "/images/dishes/millet-khichdi.jpg",
    "/images/dishes/quinoa-salad.jpg",
  ],
  "chinese": [
    "/images/dishes/chilli-paneer.jpg",
    "/images/dishes/veg-hakka-noodles.jpg",
    "/images/dishes/veg-manchurian.jpg",
    "/images/dishes/kung-pao-chicken.jpg",
    "/images/dishes/schezwan-fried-rice.jpg",
    "/images/dishes/egg-fried-rice.jpg",
  ],
  "street-food": [
    "/images/dishes/pani-puri.jpg",
    "/images/dishes/pav-bhaji.jpg",
    "/images/dishes/vada-pav.jpg",
    "/images/dishes/bhel-puri.jpg",
    "/images/dishes/dabeli.jpg",
    "/images/dishes/chicken-kathi-roll.jpg",
    "/images/dishes/chole-bhature.jpg",
    "/images/dishes/sprouts-chaat.jpg",
  ],
};

function slugifyCuisine(cuisine: string): string {
  return cuisine
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

export function getDishImageUrl(dishName: string): string | null {
  const slug = getBaseDishSlug(dishName);
  if (!AVAILABLE_DISH_IMAGE_SLUGS.has(slug)) return null;
  return `/images/dishes/${slug}.jpg`;
}

/**
 * Deterministic cuisine/restaurant cover selector.
 * When `seedKey` (e.g. restaurant externalId like "R001") is provided, restaurants
 * sharing a cuisine rotate cleanly across distinct verified studio photos of that cuisine.
 */
export function getCuisineImageUrl(cuisine: string, seedKey?: string): string | null {
  const pool = CUISINE_IMAGE_POOLS[slugifyCuisine(cuisine)];
  if (!pool || pool.length === 0) return null;
  if (!seedKey || pool.length === 1) return pool[0] ?? null;
  return pool[stableHash(seedKey) % pool.length] ?? pool[0] ?? null;
}
