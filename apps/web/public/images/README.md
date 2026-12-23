# Twiggy Genie Food Photography Assets

Every dish variant (`(Combo)`, `(Large)`, `(Regular)`, `(Special)`) maps deterministically via `apps/web/src/lib/food-images.ts` to the same base dish photograph.

## Completed Studio Photos (35 / 46 — ALL 8 cuisines richly populated!)
Saved under `apps/web/public/images/dishes/`:
- **North Indian (6):** `butter-chicken.jpg`, `dal-makhani.jpg`, `paneer-butter-masala.jpg`, `kadai-paneer.jpg`, `aloo-paratha.jpg`, `chole-bhature.jpg`
- **South Indian (4):** `mysore-masala-dosa.jpg`, `masala-dosa.jpg`, `idli-sambar.jpg`, `medu-vada.jpg`
- **Biryani (5):** `hyderabadi-chicken-biryani.jpg`, `mutton-biryani.jpg`, `paneer-biryani.jpg`, `egg-biryani.jpg`, `veg-dum-biryani.jpg`
- **Seafood (4/4 complete!):** `prawn-curry.jpg`, `crab-masala.jpg`, `fish-fry.jpg`, `veg-thali-coastal.jpg`
- **Desserts (5/5 complete!):** `gulab-jamun.jpg`, `rasmalai.jpg`, `chocolate-brownie.jpg`, `fruit-custard.jpg`, `peanut-chikki.jpg`
- **Chinese (4):** `chilli-paneer.jpg`, `veg-hakka-noodles.jpg`, `veg-manchurian.jpg`, `kung-pao-chicken.jpg`
- **Street Food (5 dedicated + Chole Bhature):** `pani-puri.jpg`, `pav-bhaji.jpg`, `bhel-puri.jpg`, `dabeli.jpg`, `chicken-kathi-roll.jpg`
- **Healthy (2):** `paneer-tikka-salad.jpg`, `grilled-chicken-bowl.jpg`

## Pending Dedicated Photos (11 / 46)
Drop each `.jpg` into `apps/web/public/images/dishes/` and add its slug to `AVAILABLE_DISH_IMAGE_SLUGS` in `apps/web/src/lib/food-images.ts`:
- `chettinad-chicken.jpg`, `egg-fried-rice.jpg`, `jeera-rice.jpg`, `lemon-rice.jpg`
- `millet-khichdi.jpg`, `quinoa-salad.jpg`, `rava-upma.jpg`, `rogan-josh.jpg`
- `schezwan-fried-rice.jpg`, `sprouts-chaat.jpg`, `vada-pav.jpg`
