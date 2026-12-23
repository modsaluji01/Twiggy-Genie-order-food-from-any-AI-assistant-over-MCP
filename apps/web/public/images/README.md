# Twiggy Genie Food Photography Assets

Every dish variant (`(Combo)`, `(Large)`, `(Regular)`, `(Special)`) maps deterministically via `apps/web/src/lib/food-images.ts` to the same base dish photograph.

## Completed Studio Photos (22 / 46 — ALL 8 cuisines covered!)
Saved under `apps/web/public/images/dishes/`:
- **North Indian (4):** `butter-chicken.jpg`, `dal-makhani.jpg`, `paneer-butter-masala.jpg`, `chole-bhature.jpg`
- **South Indian (3):** `mysore-masala-dosa.jpg`, `masala-dosa.jpg`, `idli-sambar.jpg`
- **Biryani (3):** `hyderabadi-chicken-biryani.jpg`, `paneer-biryani.jpg`, `veg-dum-biryani.jpg`
- **Seafood (4/4 complete!):** `prawn-curry.jpg`, `crab-masala.jpg`, `fish-fry.jpg`, `veg-thali-coastal.jpg`
- **Desserts (5/5 complete!):** `gulab-jamun.jpg`, `rasmalai.jpg`, `chocolate-brownie.jpg`, `fruit-custard.jpg`, `peanut-chikki.jpg`
- **Healthy (2):** `paneer-tikka-salad.jpg`, `grilled-chicken-bowl.jpg`
- **Chinese (1):** `chilli-paneer.jpg`

## Pending Dedicated Photos (24 / 46)
Drop each `.jpg` into `apps/web/public/images/dishes/` and add its slug to `AVAILABLE_DISH_IMAGE_SLUGS` in `apps/web/src/lib/food-images.ts`:
- `aloo-paratha.jpg`, `bhel-puri.jpg`, `chettinad-chicken.jpg`, `chicken-kathi-roll.jpg`
- `dabeli.jpg`, `egg-biryani.jpg`, `egg-fried-rice.jpg`, `jeera-rice.jpg`
- `kadai-paneer.jpg`, `kung-pao-chicken.jpg`, `lemon-rice.jpg`, `medu-vada.jpg`
- `millet-khichdi.jpg`, `mutton-biryani.jpg`, `pani-puri.jpg`, `pav-bhaji.jpg`
- `quinoa-salad.jpg`, `rava-upma.jpg`, `rogan-josh.jpg`, `schezwan-fried-rice.jpg`
- `sprouts-chaat.jpg`, `vada-pav.jpg`, `veg-hakka-noodles.jpg`, `veg-manchurian.jpg`
