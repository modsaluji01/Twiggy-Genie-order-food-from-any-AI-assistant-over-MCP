export interface DishNutritionProfile {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  sugarG: number;
  sodiumMg: number;
}

export interface DishNutritionEstimate {
  baseDishKey: string;
  variantLabel: "Regular" | "Large" | "Combo" | "Special" | "Standard";
  servingSizeLabel: string;
  servingGrams: number;
  description: string;
  preparationStyle: string;
  proteinSource: string;
  mainIngredients: string[];
  nutrition: DishNutritionProfile;
  isHigherProtein: boolean;
  highlights: string[];
  dataSource: "recipe_estimate";
  verified: false;
  disclaimer: string;
}

interface BaseRecipeSpec {
  description: string;
  preparationStyle: string;
  proteinSource: string;
  mainIngredients: string[];
  servingGrams: number;
  servingLabel: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  sugarG: number;
  sodiumMg: number;
}

const RECIPE_DISCLAIMER =
  "Estimated from standard Indian restaurant recipe portions. Official catalog data does not include lab-verified nutrition or exact restaurant ingredients.";

const VARIANT_MULTIPLIERS: Readonly<
  Record<DishNutritionEstimate["variantLabel"], { factor: number; note: string }>
> = {
  Standard: { factor: 1.0, note: "Standard serving" },
  Regular: { factor: 1.0, note: "Regular serving" },
  Special: { factor: 1.18, note: "Special chef portion" },
  Large: { factor: 1.35, note: "Large serving" },
  Combo: { factor: 1.45, note: "Combo meal portion" },
};

/**
 * Normalize a dish name (stripping variant suffixes) into its canonical slug key.
 */
export function getBaseDishSlug(dishName: string): string {
  return dishName
    .replace(/\s*\((Combo|Large|Regular|Special)\)\s*$/i, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function getDishVariantLabel(
  dishName: string,
): DishNutritionEstimate["variantLabel"] {
  const match = /\((Combo|Large|Regular|Special)\)\s*$/i.exec(dishName.trim());
  const raw = match?.[1]?.toLowerCase();
  if (raw === "combo") return "Combo";
  if (raw === "large") return "Large";
  if (raw === "regular") return "Regular";
  if (raw === "special") return "Special";
  return "Standard";
}

/**
 * Documented recipe-based reference profiles for all 46 unique base dish types
 * present in the official Twiggy Genie dataset (dataset/dishes.json is unmodified).
 * Values are estimates for a standard restaurant serving; never presented as medical advice.
 */
export const BASE_DISH_RECIPES: Readonly<Record<string, BaseRecipeSpec>> = {
  "aloo-paratha": {
    description: "Griddled whole-wheat flatbread stuffed with spiced mashed potatoes, served warm.",
    preparationStyle: "Tawa-griddled stuffed flatbread",
    proteinSource: "Whole wheat & dairy accompaniment",
    mainIngredients: ["Whole-wheat flour", "Potato", "Green chilli", "Coriander", "Cumin", "Ghee"],
    servingGrams: 220,
    servingLabel: "2 parathas",
    calories: 390, proteinG: 9, carbsG: 58, fatG: 14, fiberG: 6, sugarG: 3, sodiumMg: 540,
  },
  "bhel-puri": {
    description: "Crisp puffed rice tossed with sev, chopped vegetables, and tangy tamarind-mint chutneys.",
    preparationStyle: "Fresh cold-tossed street chaat",
    proteinSource: "Lentil sev & peanuts (if garnished)",
    mainIngredients: ["Puffed rice", "Sev", "Onion", "Tomato", "Tamarind chutney", "Mint chutney"],
    servingGrams: 180,
    servingLabel: "1 bowl",
    calories: 280, proteinG: 6, carbsG: 46, fatG: 8, fiberG: 4, sugarG: 12, sodiumMg: 620,
  },
  "butter-chicken": {
    description: "Char-grilled chicken simmered in a velvety spiced tomato, butter, and cashew gravy.",
    preparationStyle: "Tandoor-roasted then slow-simmered curry",
    proteinSource: "Chicken breast/thigh",
    mainIngredients: ["Chicken", "Tomato purée", "Butter", "Cream", "Cashew", "Kasuri methi"],
    servingGrams: 280,
    servingLabel: "1 bowl",
    calories: 490, proteinG: 30, carbsG: 16, fatG: 34, fiberG: 3, sugarG: 7, sodiumMg: 780,
  },
  "chettinad-chicken": {
    description: "Aromatic South Indian chicken curry simmered with roasted peppercorns, fennel, and curry leaves.",
    preparationStyle: "Slow-simmered roasted-spice gravy",
    proteinSource: "Chicken",
    mainIngredients: ["Chicken", "Black pepper", "Curry leaves", "Coconut", "Shallots", "Star anise"],
    servingGrams: 270,
    servingLabel: "1 bowl",
    calories: 430, proteinG: 29, carbsG: 14, fatG: 28, fiberG: 4, sugarG: 4, sodiumMg: 760,
  },
  "chicken-kathi-roll": {
    description: "Smoky spiced chicken wrapped in a flaky paratha with onions and tangy mint chutney.",
    preparationStyle: "Griddled wrap with tandoori filling",
    proteinSource: "Chicken",
    mainIngredients: ["Chicken tikka", "Paratha", "Onion", "Mint chutney", "Chaat masala"],
    servingGrams: 250,
    servingLabel: "1 roll",
    calories: 440, proteinG: 24, carbsG: 42, fatG: 19, fiberG: 3, sugarG: 4, sodiumMg: 740,
  },
  "chilli-paneer": {
    description: "Crisp paneer cubes tossed in a fiery Indo-Chinese soy, garlic, and bell-pepper glaze.",
    preparationStyle: "Wok-tossed stir fry",
    proteinSource: "Paneer (cottage cheese)",
    mainIngredients: ["Paneer", "Bell pepper", "Onion", "Garlic", "Soy sauce", "Green chilli"],
    servingGrams: 240,
    servingLabel: "1 plate",
    calories: 410, proteinG: 18, carbsG: 24, fatG: 27, fiberG: 3, sugarG: 6, sodiumMg: 890,
  },
  "chocolate-brownie": {
    description: "Rich, fudgy dark chocolate brownie with a crackly top and dense cocoa center.",
    preparationStyle: "Oven-baked dessert",
    proteinSource: "Cocoa & dairy/eggs (per variant)",
    mainIngredients: ["Dark chocolate", "Flour", "Butter", "Sugar", "Cocoa powder"],
    servingGrams: 110,
    servingLabel: "1 slice",
    calories: 380, proteinG: 5, carbsG: 48, fatG: 19, fiberG: 3, sugarG: 31, sodiumMg: 180,
  },
  "chole-bhature": {
    description: "Tangy Punjabi chickpea curry paired with crisp, golden puffed fried bhature.",
    preparationStyle: "Slow-cooked curry with deep-fried bread",
    proteinSource: "Chickpeas (chana)",
    mainIngredients: ["Chickpeas", "Refined flour", "Tomato", "Ginger", "Garam masala", "Tea-spiced gravy"],
    servingGrams: 340,
    servingLabel: "1 plate (2 bhature + chole)",
    calories: 640, proteinG: 18, carbsG: 86, fatG: 24, fiberG: 11, sugarG: 9, sodiumMg: 860,
  },
  "crab-masala": {
    description: "Coastal spiced crab simmered in a bold roasted coconut, chilli, and tamarind masala.",
    preparationStyle: "Coastal pan-simmered seafood curry",
    proteinSource: "Crab meat",
    mainIngredients: ["Crab", "Coconut", "Red chilli", "Tamarind", "Curry leaves", "Garlic"],
    servingGrams: 260,
    servingLabel: "1 bowl",
    calories: 320, proteinG: 26, carbsG: 11, fatG: 19, fiberG: 3, sugarG: 3, sodiumMg: 820,
  },
  "dabeli": {
    description: "Kutchi spiced potato slider tucked into toasted pav with pomegranate, sev, and chutneys.",
    preparationStyle: "Toasted street-style stuffed pav",
    proteinSource: "Peanuts & bread",
    mainIngredients: ["Pav", "Spiced potato", "Pomegranate", "Sev", "Tamarind chutney", "Masala peanuts"],
    servingGrams: 170,
    servingLabel: "1 dabeli",
    calories: 320, proteinG: 7, carbsG: 48, fatG: 11, fiberG: 4, sugarG: 10, sodiumMg: 590,
  },
  "dal-makhani": {
    description: "Whole black lentils slow-simmered overnight with butter, cream, and roasted tomatoes.",
    preparationStyle: "Slow-simmered lentil curry",
    proteinSource: "Black urad dal & kidney beans",
    mainIngredients: ["Black lentils", "Kidney beans", "Butter", "Cream", "Tomato", "Ginger-garlic"],
    servingGrams: 260,
    servingLabel: "1 bowl",
    calories: 390, proteinG: 14, carbsG: 38, fatG: 20, fiberG: 9, sugarG: 5, sodiumMg: 670,
  },
  "egg-biryani": {
    description: "Fragrant basmati rice layered with spiced boiled eggs, saffron, herbs, and caramelized onions.",
    preparationStyle: "Dum-steamed layered biryani",
    proteinSource: "Eggs",
    mainIngredients: ["Basmati rice", "Eggs", "Caramelized onion", "Mint", "Saffron", "Whole spices"],
    servingGrams: 350,
    servingLabel: "1 bowl",
    calories: 510, proteinG: 19, carbsG: 66, fatG: 18, fiberG: 3, sugarG: 4, sodiumMg: 790,
  },
  "egg-fried-rice": {
    description: "High-heat wok-tossed rice with scrambled eggs, scallions, crunchy vegetables, and soy.",
    preparationStyle: "Wok-tossed fried rice",
    proteinSource: "Eggs",
    mainIngredients: ["Rice", "Eggs", "Spring onion", "Carrot", "Soy sauce", "Garlic"],
    servingGrams: 300,
    servingLabel: "1 bowl",
    calories: 440, proteinG: 15, carbsG: 60, fatG: 15, fiberG: 3, sugarG: 3, sodiumMg: 840,
  },
  "fish-fry": {
    description: "Crisp shallow-fried fish fillet coated in tangy South Indian red chilli and turmeric masala.",
    preparationStyle: "Marinated & tawa shallow-fried",
    proteinSource: "Fish fillet",
    mainIngredients: ["Fish", "Red chilli", "Turmeric", "Ginger-garlic", "Lemon", "Curry leaves"],
    servingGrams: 190,
    servingLabel: "2 pieces",
    calories: 310, proteinG: 27, carbsG: 8, fatG: 19, fiberG: 1, sugarG: 1, sodiumMg: 580,
  },
  "fruit-custard": {
    description: "Chilled vanilla milk custard folded with seasonal diced fresh fruits.",
    preparationStyle: "Simmered & chilled dessert",
    proteinSource: "Milk",
    mainIngredients: ["Milk", "Seasonal fruits", "Vanilla custard", "Sugar"],
    servingGrams: 200,
    servingLabel: "1 bowl",
    calories: 230, proteinG: 6, carbsG: 38, fatG: 6, fiberG: 2, sugarG: 28, sodiumMg: 95,
  },
  "grilled-chicken-bowl": {
    description: "Herb-grilled sliced chicken served over balanced grains and crisp roasted vegetables.",
    preparationStyle: "Char-grilled lean protein bowl",
    proteinSource: "Chicken breast",
    mainIngredients: ["Grilled chicken", "Mixed grains", "Bell pepper", "Broccoli", "Olive oil", "Herbs"],
    servingGrams: 330,
    servingLabel: "1 bowl",
    calories: 410, proteinG: 38, carbsG: 34, fatG: 13, fiberG: 6, sugarG: 4, sodiumMg: 520,
  },
  "gulab-jamun": {
    description: "Warm golden milk-solid dumplings steeped in cardamom and rose-scented sugar syrup.",
    preparationStyle: "Fried dumplings soaked in syrup",
    proteinSource: "Milk solids (khoya)",
    mainIngredients: ["Khoya", "Flour", "Sugar syrup", "Cardamom", "Rose water", "Ghee"],
    servingGrams: 120,
    servingLabel: "2 pieces",
    calories: 340, proteinG: 5, carbsG: 54, fatG: 12, fiberG: 0, sugarG: 42, sodiumMg: 85,
  },
  "hyderabadi-chicken-biryani": {
    description: "Slow-cooked kacchi dum biryani with marinated chicken, fragrant basmati, mint, and saffron.",
    preparationStyle: "Sealed-pot dum biryani",
    proteinSource: "Chicken",
    mainIngredients: ["Basmati rice", "Chicken", "Yogurt", "Fried onion", "Saffron", "Mint & whole spices"],
    servingGrams: 380,
    servingLabel: "1 bowl",
    calories: 590, proteinG: 31, carbsG: 68, fatG: 21, fiberG: 3, sugarG: 4, sodiumMg: 890,
  },
  "idli-sambar": {
    description: "Fluffy fermented steamed rice-lentil cakes paired with hot vegetable sambar.",
    preparationStyle: "Steamed cakes with simmered lentil stew",
    proteinSource: "Urad dal & toor dal",
    mainIngredients: ["Rice", "Urad dal", "Toor dal", "Drumstick", "Tamarind", "Curry leaves"],
    servingGrams: 260,
    servingLabel: "3 idlis + sambar",
    calories: 250, proteinG: 9, carbsG: 48, fatG: 2, fiberG: 5, sugarG: 4, sodiumMg: 460,
  },
  "jeera-rice": {
    description: "Light, fluffy basmati rice tempered with crackling roasted cumin seeds and ghee.",
    preparationStyle: "Steamed & tempered rice",
    proteinSource: "Basmati rice",
    mainIngredients: ["Basmati rice", "Cumin seeds", "Ghee", "Bay leaf", "Coriander"],
    servingGrams: 220,
    servingLabel: "1 bowl",
    calories: 270, proteinG: 5, carbsG: 48, fatG: 6, fiberG: 1, sugarG: 0, sodiumMg: 310,
  },
  "kadai-paneer": {
    description: "Paneer and crisp capsicum tossed in a freshly pounded coriander-red chilli tomato masala.",
    preparationStyle: "Wok-seared kadai masala",
    proteinSource: "Paneer (cottage cheese)",
    mainIngredients: ["Paneer", "Capsicum", "Tomato", "Coriander seeds", "Red chilli", "Cream"],
    servingGrams: 260,
    servingLabel: "1 bowl",
    calories: 420, proteinG: 18, carbsG: 18, fatG: 31, fiberG: 4, sugarG: 7, sodiumMg: 690,
  },
  "kung-pao-chicken": {
    description: "Savory-spicy stir-fried chicken with crisp peppers, dried chillies, soy glaze, and peanuts.",
    preparationStyle: "High-heat wok stir fry",
    proteinSource: "Chicken & peanuts",
    mainIngredients: ["Chicken", "Peanuts", "Bell pepper", "Dried red chilli", "Soy sauce", "Garlic"],
    servingGrams: 270,
    servingLabel: "1 bowl",
    calories: 420, proteinG: 29, carbsG: 24, fatG: 23, fiberG: 3, sugarG: 9, sodiumMg: 920,
  },
  "lemon-rice": {
    description: "Bright, zesty South Indian rice tempered with mustard seeds, curry leaves, turmeric, and lime.",
    preparationStyle: "Tempered pan-tossed rice",
    proteinSource: "Rice & tempered lentils",
    mainIngredients: ["Rice", "Lemon juice", "Mustard seeds", "Curry leaves", "Chana dal", "Turmeric"],
    servingGrams: 240,
    servingLabel: "1 bowl",
    calories: 290, proteinG: 6, carbsG: 49, fatG: 8, fiberG: 2, sugarG: 1, sodiumMg: 430,
  },
  "masala-dosa": {
    description: "Crisp golden fermented rice-lentil crepe folded around spiced turmeric potato filling.",
    preparationStyle: "Griddled crispy crepe",
    proteinSource: "Urad dal batter",
    mainIngredients: ["Rice batter", "Urad dal", "Potato", "Mustard seeds", "Curry leaves", "Turmeric"],
    servingGrams: 250,
    servingLabel: "1 dosa + filling",
    calories: 340, proteinG: 8, carbsG: 54, fatG: 10, fiberG: 4, sugarG: 3, sodiumMg: 540,
  },
  "medu-vada": {
    description: "Crisp golden savory urad dal lentil fritters with soft centers, black pepper, and curry leaves.",
    preparationStyle: "Deep-fried lentil doughnut",
    proteinSource: "Urad dal",
    mainIngredients: ["Urad dal", "Black pepper", "Curry leaves", "Ginger", "Green chilli"],
    servingGrams: 160,
    servingLabel: "2 vadas",
    calories: 310, proteinG: 10, carbsG: 32, fatG: 16, fiberG: 5, sugarG: 1, sodiumMg: 410,
  },
  "millet-khichdi": {
    description: "Warm, comforting foxtail millet and moong dal porridge tempered gently with cumin and ghee.",
    preparationStyle: "One-pot slow-simmered khichdi",
    proteinSource: "Moong dal & millet",
    mainIngredients: ["Foxtail millet", "Moong dal", "Vegetables", "Cumin", "Turmeric", "Ghee"],
    servingGrams: 300,
    servingLabel: "1 bowl",
    calories: 310, proteinG: 12, carbsG: 46, fatG: 8, fiberG: 8, sugarG: 2, sodiumMg: 390,
  },
  "mutton-biryani": {
    description: "Rich slow-braised tender mutton layered under saffron basmati rice with mint and caramelized onion.",
    preparationStyle: "Sealed-pot dum biryani",
    proteinSource: "Mutton (lamb/goat)",
    mainIngredients: ["Basmati rice", "Mutton", "Yogurt", "Fried onion", "Saffron", "Whole spices"],
    servingGrams: 390,
    servingLabel: "1 bowl",
    calories: 650, proteinG: 32, carbsG: 66, fatG: 28, fiberG: 3, sugarG: 4, sodiumMg: 920,
  },
  "mysore-masala-dosa": {
    description: "Extra-crisp golden crepe layered with fiery roasted garlic-red chilli chutney and potato masala.",
    preparationStyle: "Griddled crepe with spicy chutney spread",
    proteinSource: "Urad dal batter",
    mainIngredients: ["Rice batter", "Urad dal", "Red chilli chutney", "Potato", "Ghee", "Curry leaves"],
    servingGrams: 265,
    servingLabel: "1 dosa + spicy chutney",
    calories: 380, proteinG: 9, carbsG: 55, fatG: 14, fiberG: 4, sugarG: 4, sodiumMg: 630,
  },
  "paneer-biryani": {
    description: "Spiced grilled paneer cubes layered with long-grain basmati rice, mint, and aromatic spices.",
    preparationStyle: "Dum-steamed layered biryani",
    proteinSource: "Paneer (cottage cheese)",
    mainIngredients: ["Basmati rice", "Paneer", "Yogurt", "Mint", "Fried onion", "Saffron"],
    servingGrams: 360,
    servingLabel: "1 bowl",
    calories: 540, proteinG: 20, carbsG: 62, fatG: 23, fiberG: 4, sugarG: 5, sodiumMg: 760,
  },
  "paneer-butter-masala": {
    description: "Soft paneer cubes bathed in a silky, lightly sweet tomato-cashew-butter makhani gravy.",
    preparationStyle: "Slow-simmered creamy curry",
    proteinSource: "Paneer (cottage cheese)",
    mainIngredients: ["Paneer", "Tomato", "Butter", "Cream", "Cashew", "Kasuri methi"],
    servingGrams: 270,
    servingLabel: "1 bowl",
    calories: 460, proteinG: 18, carbsG: 20, fatG: 35, fiberG: 3, sugarG: 8, sodiumMg: 720,
  },
  "paneer-tikka-salad": {
    description: "Smoky charred paneer tikka tossed with crisp greens, cucumber, cherry tomatoes, and mint dressing.",
    preparationStyle: "Grilled protein with fresh salad toss",
    proteinSource: "Paneer (cottage cheese)",
    mainIngredients: ["Paneer tikka", "Mixed greens", "Cucumber", "Tomato", "Bell pepper", "Mint yogurt"],
    servingGrams: 280,
    servingLabel: "1 bowl",
    calories: 340, proteinG: 22, carbsG: 14, fatG: 22, fiberG: 4, sugarG: 5, sodiumMg: 480,
  },
  "pani-puri": {
    description: "Hollow crisp puris filled with spiced potato and chickpeas, paired with chilled mint-tamarind water.",
    preparationStyle: "Crisp street snack served cold",
    proteinSource: "Chickpeas (minor)",
    mainIngredients: ["Wheat/semolina puris", "Potato", "Chickpeas", "Mint water", "Tamarind", "Black salt"],
    servingGrams: 180,
    servingLabel: "6 puris",
    calories: 220, proteinG: 5, carbsG: 39, fatG: 5, fiberG: 4, sugarG: 7, sodiumMg: 690,
  },
  "pav-bhaji": {
    description: "Rich buttered spiced vegetable mash topped with coriander and lime, served with toasted pav buns.",
    preparationStyle: "Tawa-mashed vegetable curry & buttered rolls",
    proteinSource: "Mixed vegetables & buttered pav",
    mainIngredients: ["Potato", "Peas", "Cauliflower", "Tomato", "Butter", "Pav buns"],
    servingGrams: 310,
    servingLabel: "1 plate (2 pav + bhaji)",
    calories: 490, proteinG: 12, carbsG: 66, fatG: 20, fiberG: 7, sugarG: 8, sodiumMg: 840,
  },
  "peanut-chikki": {
    description: "Crunchy caramelized jaggery brittle studded with roasted golden peanuts.",
    preparationStyle: "Caramelized nut brittle",
    proteinSource: "Peanuts",
    mainIngredients: ["Roasted peanuts", "Jaggery", "Cardamom", "Ghee"],
    servingGrams: 60,
    servingLabel: "2 squares",
    calories: 290, proteinG: 9, carbsG: 28, fatG: 16, fiberG: 3, sugarG: 21, sodiumMg: 45,
  },
  "prawn-curry": {
    description: "Succulent prawns simmered in a tangy coconut, tomato, and roasted coastal spice gravy.",
    preparationStyle: "Coastal simmered seafood curry",
    proteinSource: "Prawns (shellfish)",
    mainIngredients: ["Prawns", "Coconut milk", "Tomato", "Curry leaves", "Tamarind", "Garlic"],
    servingGrams: 260,
    servingLabel: "1 bowl",
    calories: 340, proteinG: 25, carbsG: 12, fatG: 21, fiberG: 2, sugarG: 4, sodiumMg: 780,
  },
  "quinoa-salad": {
    description: "Fluffy tri-color quinoa tossed with crisp cucumber, peppers, herbs, and zesty lemon dressing.",
    preparationStyle: "Chilled grain & vegetable salad",
    proteinSource: "Quinoa & seeds",
    mainIngredients: ["Quinoa", "Cucumber", "Cherry tomato", "Bell pepper", "Lemon dressing", "Fresh herbs"],
    servingGrams: 260,
    servingLabel: "1 bowl",
    calories: 290, proteinG: 11, carbsG: 38, fatG: 10, fiberG: 6, sugarG: 4, sodiumMg: 310,
  },
  "rasmalai": {
    description: "Soft cottage-cheese patties soaked in chilled saffron, cardamom, and pistachio-studded milk.",
    preparationStyle: "Poached & chilled milk dessert",
    proteinSource: "Milk & chhena (paneer)",
    mainIngredients: ["Chhena", "Milk", "Saffron", "Cardamom", "Pistachio", "Sugar"],
    servingGrams: 160,
    servingLabel: "2 pieces",
    calories: 280, proteinG: 10, carbsG: 30, fatG: 13, fiberG: 1, sugarG: 24, sodiumMg: 110,
  },
  "rava-upma": {
    description: "Warm savory roasted semolina cooked with mustard seeds, curry leaves, green peas, and ginger.",
    preparationStyle: "Pan-cooked savory porridge",
    proteinSource: "Semolina & tempered dal",
    mainIngredients: ["Semolina (rava)", "Mustard seeds", "Curry leaves", "Peas", "Ginger", "Ghee"],
    servingGrams: 240,
    servingLabel: "1 bowl",
    calories: 280, proteinG: 8, carbsG: 44, fatG: 8, fiberG: 3, sugarG: 2, sodiumMg: 490,
  },
  "rogan-josh": {
    description: "Slow-braised aromatic Kashmiri lamb curry infused with Kashmiri chilli, fennel, and ginger.",
    preparationStyle: "Slow-braised spiced meat curry",
    proteinSource: "Lamb/mutton",
    mainIngredients: ["Mutton", "Kashmiri chilli", "Yogurt", "Fennel powder", "Dry ginger", "Whole spices"],
    servingGrams: 280,
    servingLabel: "1 bowl",
    calories: 470, proteinG: 30, carbsG: 9, fatG: 35, fiberG: 2, sugarG: 3, sodiumMg: 710,
  },
  "schezwan-fried-rice": {
    description: "Smoky wok-tossed rice coated in spicy garlic-Sichuan pepper chilli sauce and crisp vegetables.",
    preparationStyle: "High-heat wok-tossed rice",
    proteinSource: "Mixed vegetables & rice",
    mainIngredients: ["Rice", "Schezwan chilli paste", "Garlic", "Cabbage", "Carrot", "Spring onion"],
    servingGrams: 300,
    servingLabel: "1 bowl",
    calories: 410, proteinG: 8, carbsG: 64, fatG: 13, fiberG: 4, sugarG: 5, sodiumMg: 910,
  },
  "sprouts-chaat": {
    description: "Crunchy steamed moong sprouts tossed with tomato, cucumber, lime juice, and roasted cumin.",
    preparationStyle: "Light fresh-tossed salad chaat",
    proteinSource: "Moong sprouts",
    mainIngredients: ["Moong sprouts", "Cucumber", "Tomato", "Pomegranate", "Lime", "Chaat masala"],
    servingGrams: 210,
    servingLabel: "1 bowl",
    calories: 190, proteinG: 12, carbsG: 31, fatG: 2, fiberG: 8, sugarG: 6, sodiumMg: 340,
  },
  "vada-pav": {
    description: "Crisp spiced potato fritter tucked inside soft pav bread with fiery dry garlic chutney.",
    preparationStyle: "Deep-fried fritter inside soft roll",
    proteinSource: "Gram flour & potato",
    mainIngredients: ["Pav", "Potato", "Gram flour", "Green chilli", "Garlic chutney", "Mustard seeds"],
    servingGrams: 165,
    servingLabel: "1 vada pav",
    calories: 330, proteinG: 7, carbsG: 49, fatG: 12, fiberG: 4, sugarG: 4, sodiumMg: 620,
  },
  "veg-dum-biryani": {
    description: "Long-grain basmati rice dum-steamed with spiced garden vegetables, mint, saffron, and fried onions.",
    preparationStyle: "Sealed-pot dum biryani",
    proteinSource: "Vegetables, peas & yogurt",
    mainIngredients: ["Basmati rice", "Mixed vegetables", "Yogurt", "Mint", "Fried onion", "Saffron"],
    servingGrams: 350,
    servingLabel: "1 bowl",
    calories: 440, proteinG: 11, carbsG: 69, fatG: 13, fiberG: 6, sugarG: 5, sodiumMg: 720,
  },
  "veg-hakka-noodles": {
    description: "Springy wok-tossed noodles with crisp julienned peppers, cabbage, carrots, and light soy.",
    preparationStyle: "High-heat wok stir fry",
    proteinSource: "Wheat noodles & vegetables",
    mainIngredients: ["Hakka noodles", "Cabbage", "Bell pepper", "Carrot", "Soy sauce", "Garlic"],
    servingGrams: 290,
    servingLabel: "1 bowl",
    calories: 390, proteinG: 10, carbsG: 60, fatG: 12, fiberG: 4, sugarG: 5, sodiumMg: 860,
  },
  "veg-manchurian": {
    description: "Crispy vegetable dumplings glazed in a tangy dark soy, ginger, garlic, and spring-onion sauce.",
    preparationStyle: "Fried dumplings in wok glaze",
    proteinSource: "Vegetables & soy sauce",
    mainIngredients: ["Cabbage", "Carrot", "Spring onion", "Garlic", "Soy sauce", "Cornflour"],
    servingGrams: 260,
    servingLabel: "1 plate",
    calories: 370, proteinG: 8, carbsG: 48, fatG: 16, fiberG: 5, sugarG: 9, sodiumMg: 940,
  },
  "veg-thali-coastal": {
    description: "Balanced coastal vegetarian platter with rice, coconut curry, rasam, poriyal, papad, and pickle.",
    preparationStyle: "Traditional multi-bowl coastal platter",
    proteinSource: "Lentils, coconut & vegetables",
    mainIngredients: ["Steamed rice", "Dal/sambar", "Coconut vegetable curry", "Rasam", "Poriyal", "Papad"],
    servingGrams: 460,
    servingLabel: "1 full thali",
    calories: 560, proteinG: 16, carbsG: 84, fatG: 18, fiberG: 10, sugarG: 7, sodiumMg: 880,
  },
};

/**
 * Look up documented recipe-based nutrition estimate for any dish name.
 * Returns null if no reference profile exists (never fabricates unknown dishes).
 */
export function getDishNutritionEstimate(dishName: string): DishNutritionEstimate | null {
  const baseDishKey = getBaseDishSlug(dishName);
  const spec = BASE_DISH_RECIPES[baseDishKey];
  if (!spec) return null;

  const variantLabel = getDishVariantLabel(dishName);
  const { factor, note } = VARIANT_MULTIPLIERS[variantLabel];
  const scale = (n: number) => Math.round(n * factor);

  const nutrition: DishNutritionProfile = {
    calories: scale(spec.calories),
    proteinG: scale(spec.proteinG),
    carbsG: scale(spec.carbsG),
    fatG: scale(spec.fatG),
    fiberG: scale(spec.fiberG),
    sugarG: scale(spec.sugarG),
    sodiumMg: scale(spec.sodiumMg),
  };

  const isHigherProtein = nutrition.proteinG >= 20;
  const highlights: string[] = [];
  if (isHigherProtein) highlights.push(`Higher-protein option (~${nutrition.proteinG}g est.)`);
  if (nutrition.fiberG >= 6) highlights.push(`Source of dietary fibre (~${nutrition.fiberG}g est.)`);
  if (nutrition.calories <= 320) highlights.push(`Lighter calorie portion (~${nutrition.calories} kcal est.)`);
  if (nutrition.sodiumMg >= 800) highlights.push("Higher sodium recipe (moderation advised)");

  return {
    baseDishKey,
    variantLabel,
    servingSizeLabel: `${spec.servingLabel} (${note})`,
    servingGrams: scale(spec.servingGrams),
    description: spec.description,
    preparationStyle: spec.preparationStyle,
    proteinSource: spec.proteinSource,
    mainIngredients: spec.mainIngredients,
    nutrition,
    isHigherProtein,
    highlights,
    dataSource: "recipe_estimate",
    verified: false,
    disclaimer: RECIPE_DISCLAIMER,
  };
}
