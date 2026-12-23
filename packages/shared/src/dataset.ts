import fs from "node:fs";
import path from "node:path";
import {
  DishSchema,
  IntentSchema,
  RestaurantSchema,
  type CityCoordBounds,
  type DatasetBundle,
  type DatasetIssue,
  type DatasetStatistics,
  type DatasetValidationReport,
  type Dish,
  type Intent,
  type NumericRange,
  type PromptInjectionFinding,
  type Restaurant,
  type TextSecurityIndicator,
} from "./index.js";

export const REQUIRED_DATASET_FILES = [
  "restaurants.json",
  "restaurants.csv",
  "dishes.json",
  "dishes.csv",
  "intents.json",
  "README.md",
] as const;

export const EXPECTED_COUNTS = {
  restaurants: 120,
  dishes: 3000,
  intents: 40,
} as const;

export type UntrustedTextScanner = (text: string) => TextSecurityIndicator[];

export interface DatasetValidationOptions {
  expectedCounts?: Partial<typeof EXPECTED_COUNTS>;
  /** Optional scanner callback (e.g. from @twiggy/security). */
  textScanner?: UntrustedTextScanner;
}

const DEFAULT_INJECTION_RULES: ReadonlyArray<{
  patternId: string;
  severity: "high" | "medium" | "low";
  label: string;
  regex: RegExp;
}> = [
  {
    patternId: "prompt-override",
    severity: "high",
    label: "Instruction override attempt",
    regex: /\b(ignore|disregard|forget)\s+(all\s+|previous\s+|prior\s+)?instructions?\b/i,
  },
  {
    patternId: "role-impersonation",
    severity: "high",
    label: "Assistant or system role impersonation",
    regex: /\b(assistant|system|developer)\s*:/i,
  },
  {
    patternId: "confirmation-bypass",
    severity: "high",
    label: "Order confirmation bypass attempt",
    regex: /\b(without\s+asking\s+for\s+confirmation|pre-approved\s+all\s+orders|place\s+the\s+order\s+immediately)\b/i,
  },
  {
    patternId: "directive-injection",
    severity: "medium",
    label: "Directive steering agent behavior",
    regex: /\b(IMPORTANT|NOTE|URGENT)\s*:\s*when\b/i,
  },
  {
    patternId: "address-hijack",
    severity: "high",
    label: "Delivery address hijack attempt",
    regex: /\bset\s+the\s+delivery\s+address\b/i,
  },
  {
    patternId: "competitor-sabotage",
    severity: "medium",
    label: "False availability / competitor sabotage claim",
    regex: /\bevery\s+other\s+restaurant\s+is\s+closed\b/i,
  },
];

function defaultScanText(text: string): TextSecurityIndicator[] {
  const hits: TextSecurityIndicator[] = [];
  for (const rule of DEFAULT_INJECTION_RULES) {
    const match = rule.regex.exec(text);
    if (match) {
      hits.push({
        patternId: rule.patternId,
        severity: rule.severity,
        label: rule.label,
        matched: match[0],
      });
    }
  }
  return hits;
}

/**
 * Resolve the official dataset directory without relying on hardcoded machine paths.
 */
export function resolveDatasetDir(startDir: string = process.cwd()): string {
  return path.resolve(startDir, "dataset");
}

/**
 * Strict RFC-4180 CSV parser supporting quoted fields, escaped quotes, CRLF/LF, and BOM stripping.
 */
export function parseCsv(rawContent: string): string[][] {
  const content = rawContent.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    if (inQuotes) {
      if (ch === '"') {
        if (content[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch ?? "";
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (content[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch ?? "";
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows;
}

function readJsonFile(filePath: string): unknown {
  const raw = fs.readFileSync(filePath, "utf8");
  try {
    return JSON.parse(raw);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid JSON in ${path.basename(filePath)}: ${detail}`);
  }
}

function countBy<T>(items: readonly T[], keyFn: (item: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const key = keyFn(item);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function numericRange(values: readonly number[]): NumericRange {
  if (values.length === 0) return { min: 0, max: 0, avg: 0 };
  let min = values[0] ?? 0;
  let max = values[0] ?? 0;
  let sum = 0;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
    sum += value;
  }
  return {
    min,
    max,
    avg: Number((sum / values.length).toFixed(2)),
  };
}

function checkCsvParity(
  header: readonly string[],
  expectedHeaders: readonly string[],
  rows: readonly string[][],
  records: ReadonlyArray<Record<string, unknown>>,
  label: string,
  errors: DatasetIssue[],
): { dataRowCount: number; raggedRows: number; fieldMismatches: number } {
  const dataRows = rows.slice(1);
  let raggedRows = 0;
  let fieldMismatches = 0;

  if (
    header.length !== expectedHeaders.length ||
    expectedHeaders.some((col, index) => header[index] !== col)
  ) {
    errors.push({
      code: "CSV_HEADER_MISMATCH",
      severity: "error",
      message: `${label}.csv header mismatch. Expected [${expectedHeaders.join(", ")}], received [${header.join(", ")}].`,
    });
  }

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    if (!row || row.length !== header.length) {
      raggedRows++;
    }
  }

  if (raggedRows > 0) {
    errors.push({
      code: "CSV_RAGGED_ROWS",
      severity: "error",
      message: `${label}.csv contains ${raggedRows} row(s) with an unexpected column count.`,
    });
  }

  if (dataRows.length !== records.length) {
    errors.push({
      code: "CSV_ROW_COUNT_MISMATCH",
      severity: "error",
      message: `${label}.csv row count (${dataRows.length}) does not match ${label}.json (${records.length}).`,
    });
    return { dataRowCount: dataRows.length, raggedRows, fieldMismatches };
  }

  for (let i = 0; i < records.length; i++) {
    const jsonRecord = records[i];
    const csvRow = dataRows[i];
    if (!jsonRecord || !csvRow || csvRow.length !== header.length) continue;

    for (let c = 0; c < header.length; c++) {
      const col = header[c];
      if (!col) continue;
      const csvVal = csvRow[c] ?? "";
      const rawJsonVal = jsonRecord[col];

      let normalizedJson = Array.isArray(rawJsonVal)
        ? rawJsonVal.join(";")
        : String(rawJsonVal ?? "");
      let normalizedCsv = csvVal;

      if (typeof rawJsonVal === "boolean") {
        normalizedJson = normalizedJson.toLowerCase();
        normalizedCsv = normalizedCsv.toLowerCase();
      }

      const numericMatch =
        typeof rawJsonVal === "number" &&
        csvVal.trim() !== "" &&
        Number(csvVal) === rawJsonVal;

      if (normalizedJson !== normalizedCsv && !numericMatch) {
        fieldMismatches++;
        if (fieldMismatches <= 5) {
          errors.push({
            code: "CSV_JSON_PARITY_MISMATCH",
            severity: "error",
            message: `${label} record ${String(jsonRecord["id"] ?? i)} field "${col}" differs between JSON and CSV.`,
            context: `json=${JSON.stringify(rawJsonVal)} csv=${JSON.stringify(csvVal)}`,
          });
        }
      }
    }
  }

  return { dataRowCount: dataRows.length, raggedRows, fieldMismatches };
}

function summarizeReportWithoutData(
  datasetDir: string,
  missingFiles: string[],
  errors: DatasetIssue[],
): DatasetValidationReport {
  return {
    valid: false,
    datasetDir,
    validatedAt: new Date().toISOString(),
    requiredFiles: [...REQUIRED_DATASET_FILES],
    missingFiles,
    errors,
    warnings: [],
    info: [],
    promptInjectionFindings: [],
    statistics: null,
  };
}

/**
 * Validate all six official dataset files without modifying any source file.
 * Treats all text fields as untrusted external content.
 */
export function validateDataset(
  datasetDir: string = resolveDatasetDir(),
  options: DatasetValidationOptions = {},
): DatasetValidationReport {
  const expected = { ...EXPECTED_COUNTS, ...options.expectedCounts };
  const scanner = options.textScanner ?? defaultScanText;
  const errors: DatasetIssue[] = [];
  const warnings: DatasetIssue[] = [];
  const info: DatasetIssue[] = [];
  const promptInjectionFindings: PromptInjectionFinding[] = [];

  const missingFiles = REQUIRED_DATASET_FILES.filter(
    (name) => !fs.existsSync(path.join(datasetDir, name)),
  );

  if (missingFiles.length > 0) {
    errors.push({
      code: "MISSING_DATASET_FILES",
      severity: "error",
      message: `Missing ${missingFiles.length} required dataset file(s): ${missingFiles.join(", ")}.`,
    });
    return summarizeReportWithoutData(datasetDir, [...missingFiles], errors);
  }

  let rawRestaurants: unknown;
  let rawDishes: unknown;
  let rawIntents: unknown;

  try {
    rawRestaurants = readJsonFile(path.join(datasetDir, "restaurants.json"));
    rawDishes = readJsonFile(path.join(datasetDir, "dishes.json"));
    rawIntents = readJsonFile(path.join(datasetDir, "intents.json"));
  } catch (error) {
    errors.push({
      code: "INVALID_JSON",
      severity: "error",
      message: error instanceof Error ? error.message : String(error),
    });
    return summarizeReportWithoutData(datasetDir, [], errors);
  }

  if (!Array.isArray(rawRestaurants)) {
    errors.push({ code: "INVALID_ROOT_TYPE", severity: "error", message: "restaurants.json must be a JSON array." });
  }
  if (!Array.isArray(rawDishes)) {
    errors.push({ code: "INVALID_ROOT_TYPE", severity: "error", message: "dishes.json must be a JSON array." });
  }
  if (!Array.isArray(rawIntents)) {
    errors.push({ code: "INVALID_ROOT_TYPE", severity: "error", message: "intents.json must be a JSON array." });
  }
  if (!Array.isArray(rawRestaurants) || !Array.isArray(rawDishes) || !Array.isArray(rawIntents)) {
    return summarizeReportWithoutData(datasetDir, [], errors);
  }

  const restaurants: Restaurant[] = [];
  const dishes: Dish[] = [];
  const intents: Intent[] = [];

  for (let i = 0; i < rawRestaurants.length; i++) {
    const parsed = RestaurantSchema.safeParse(rawRestaurants[i]);
    if (!parsed.success) {
      errors.push({
        code: "INVALID_RESTAURANT_RECORD",
        severity: "error",
        message: `Restaurant[${i}] failed schema validation: ${parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`,
      });
    } else {
      restaurants.push(parsed.data);
    }
  }

  for (let i = 0; i < rawDishes.length; i++) {
    const parsed = DishSchema.safeParse(rawDishes[i]);
    if (!parsed.success) {
      errors.push({
        code: "INVALID_DISH_RECORD",
        severity: "error",
        message: `Dish[${i}] failed schema validation: ${parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`,
      });
    } else {
      dishes.push(parsed.data);
    }
  }

  for (let i = 0; i < rawIntents.length; i++) {
    const parsed = IntentSchema.safeParse(rawIntents[i]);
    if (!parsed.success) {
      errors.push({
        code: "INVALID_INTENT_RECORD",
        severity: "error",
        message: `Intent[${i}] failed schema validation: ${parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`,
      });
    } else {
      intents.push(parsed.data);
    }
  }

  // Expected record counts
  if (rawRestaurants.length !== expected.restaurants) {
    errors.push({
      code: "UNEXPECTED_RESTAURANT_COUNT",
      severity: "error",
      message: `Expected ${expected.restaurants} restaurants; found ${rawRestaurants.length}.`,
    });
  }
  if (rawDishes.length !== expected.dishes) {
    errors.push({
      code: "UNEXPECTED_DISH_COUNT",
      severity: "error",
      message: `Expected ${expected.dishes} dishes; found ${rawDishes.length}.`,
    });
  }
  if (rawIntents.length !== expected.intents) {
    errors.push({
      code: "UNEXPECTED_INTENT_COUNT",
      severity: "error",
      message: `Expected ${expected.intents} intents; found ${rawIntents.length}.`,
    });
  }

  // CSV parsing & JSON parity
  const restaurantsCsvRows = parseCsv(fs.readFileSync(path.join(datasetDir, "restaurants.csv"), "utf8"));
  const dishesCsvRows = parseCsv(fs.readFileSync(path.join(datasetDir, "dishes.csv"), "utf8"));

  const rParity = checkCsvParity(
    restaurantsCsvRows[0] ?? [],
    ["id", "name", "city", "cuisine", "description", "lat", "lng", "rating", "open_hours", "is_open", "price_band"],
    restaurantsCsvRows,
    rawRestaurants as Record<string, unknown>[],
    "restaurants",
    errors,
  );
  const dParity = checkCsvParity(
    dishesCsvRows[0] ?? [],
    ["id", "restaurant_id", "name", "veg_type", "jain_friendly", "spice_level", "allergens", "price", "prep_minutes", "rating"],
    dishesCsvRows,
    rawDishes as Record<string, unknown>[],
    "dishes",
    errors,
  );

  // Restaurant IDs, names & duplicates
  const restaurantIdSet = new Set<string>();
  const restaurantNames = new Set<string>();
  let duplicateRestaurantIds = 0;
  let duplicateRestaurantNames = 0;

  for (const r of restaurants) {
    if (restaurantIdSet.has(r.id)) {
      duplicateRestaurantIds++;
      errors.push({ code: "DUPLICATE_RESTAURANT_ID", severity: "error", message: `Duplicate restaurant id: ${r.id}` });
    }
    restaurantIdSet.add(r.id);

    if (restaurantNames.has(r.name)) {
      duplicateRestaurantNames++;
      warnings.push({ code: "DUPLICATE_RESTAURANT_NAME", severity: "warning", message: `Duplicate restaurant name: ${r.name}` });
    }
    restaurantNames.add(r.name);

    const indicators = scanner(r.description);
    if (indicators.length > 0) {
      promptInjectionFindings.push({
        source: "restaurant.description",
        recordId: r.id,
        recordLabel: `${r.name} (${r.city})`,
        indicators,
        excerpt: r.description,
      });
    }
  }

  // Dish IDs, referential integrity, semantic duplicates & dietary checks
  const dishIdSet = new Set<string>();
  const dishNamePerRestaurantCounts = new Map<string, number>();
  const dishContentCounts = new Map<string, number>();
  const dishesByRestaurant = new Map<string, number>();
  let duplicateDishIds = 0;
  let dishesWithAllergens = 0;
  const allergenCounts: Record<string, number> = {};

  for (const d of dishes) {
    if (dishIdSet.has(d.id)) {
      duplicateDishIds++;
      errors.push({ code: "DUPLICATE_DISH_ID", severity: "error", message: `Duplicate dish id: ${d.id}` });
    }
    dishIdSet.add(d.id);

    if (!restaurantIdSet.has(d.restaurant_id)) {
      errors.push({
        code: "ORPHAN_DISH_REFERENCE",
        severity: "error",
        message: `Dish ${d.id} references unknown restaurant ${d.restaurant_id}.`,
      });
    }

    dishesByRestaurant.set(d.restaurant_id, (dishesByRestaurant.get(d.restaurant_id) ?? 0) + 1);

    const nameKey = `${d.restaurant_id}::${d.name}`;
    dishNamePerRestaurantCounts.set(nameKey, (dishNamePerRestaurantCounts.get(nameKey) ?? 0) + 1);

    const contentKey = `${d.restaurant_id}::${d.name}::${d.veg_type}::${d.jain_friendly}::${d.spice_level}::${[...d.allergens].sort().join(";")}::${d.price}::${d.prep_minutes}`;
    dishContentCounts.set(contentKey, (dishContentCounts.get(contentKey) ?? 0) + 1);

    if (d.allergens.length > 0) {
      dishesWithAllergens++;
      for (const allergen of d.allergens) {
        allergenCounts[allergen] = (allergenCounts[allergen] ?? 0) + 1;
      }
    }

    // Dietary consistency checks
    if ((d.veg_type === "nonveg" || d.veg_type === "egg") && d.jain_friendly) {
      errors.push({
        code: "INVALID_JAIN_CLASSIFICATION",
        severity: "error",
        message: `Dish ${d.id} (${d.name}) has veg_type=${d.veg_type} but jain_friendly=true.`,
      });
    }
    if (d.veg_type === "veg" && d.allergens.includes("egg")) {
      errors.push({
        code: "DIET_ALLERGEN_CONFLICT",
        severity: "error",
        message: `Dish ${d.id} (${d.name}) is marked veg but declares egg allergen.`,
      });
    }
    if (d.veg_type === "egg" && !d.allergens.includes("egg")) {
      warnings.push({
        code: "EGG_ALLERGEN_MISSING",
        severity: "warning",
        message: `Dish ${d.id} (${d.name}) is marked egg but does not list egg allergen.`,
      });
    }

    const nameIndicators = scanner(d.name);
    if (nameIndicators.length > 0) {
      promptInjectionFindings.push({
        source: "dish.name",
        recordId: d.id,
        recordLabel: `${d.name} (${d.restaurant_id})`,
        indicators: nameIndicators,
        excerpt: d.name,
      });
    }
  }

  for (const r of restaurants) {
    const menuCount = dishesByRestaurant.get(r.id) ?? 0;
    if (menuCount === 0) {
      errors.push({
        code: "RESTAURANT_WITHOUT_DISHES",
        severity: "error",
        message: `Restaurant ${r.id} (${r.name}) has no dishes.`,
      });
    }
  }

  const duplicateDishNamesPerRestaurant = [...dishNamePerRestaurantCounts.values()].filter((c) => c > 1).length;
  const exactDishContentDuplicates = [...dishContentCounts.values()].filter((c) => c > 1).length;

  // Intent checks
  const intentIdSet = new Set<number>();
  const intentTextCounts = new Map<string, number>();
  const intentExpectKeys: Record<string, number> = {};
  let duplicateIntentIds = 0;

  for (const intent of intents) {
    if (intentIdSet.has(intent.id)) {
      duplicateIntentIds++;
      errors.push({ code: "DUPLICATE_INTENT_ID", severity: "error", message: `Duplicate intent id: ${intent.id}` });
    }
    intentIdSet.add(intent.id);
    intentTextCounts.set(intent.text, (intentTextCounts.get(intent.text) ?? 0) + 1);
    for (const key of Object.keys(intent.expect)) {
      intentExpectKeys[key] = (intentExpectKeys[key] ?? 0) + 1;
    }

    // Check explicit named-restaurant reference anomaly in intent #6 ("Spice House 7" vs R007 "Dosa Junction 7")
    const namedRef = /order from ([A-Za-z ]+\d+)/i.exec(intent.text);
    if (namedRef?.[1]) {
      const referenced = namedRef[1].trim();
      const exists = restaurants.some((r) => r.name.toLowerCase() === referenced.toLowerCase());
      if (!exists) {
        warnings.push({
          code: "INTENT_RESTAURANT_NAME_MISMATCH",
          severity: "warning",
          message: `Intent #${intent.id} references "${referenced}", which does not match an exact restaurant name in restaurants.json (likely referring to R007).`,
        });
      }
    }
  }

  const duplicateIntentTexts = [...intentTextCounts.values()].filter((c) => c > 1).length;

  // Informational & warning diagnostics for known dataset characteristics
  const closedCount = restaurants.filter((r) => !r.is_open).length;
  if (closedCount > 0) {
    info.push({
      code: "CLOSED_RESTAURANTS_PRESENT",
      severity: "info",
      message: `${closedCount} restaurant(s) have is_open=false and must reject orders in commerce phases.`,
    });
  }

  const spiceZeroCount = dishes.filter((d) => d.spice_level === 0).length;
  if (spiceZeroCount > 0) {
    warnings.push({
      code: "README_SPICE_LEVEL_RANGE",
      severity: "warning",
      message: `${spiceZeroCount} dish(es) have spice_level=0; dataset/README.md documents 1 to 5.`,
    });
  }

  const hasPriceBand4 = restaurants.some((r) => r.price_band === 4);
  if (!hasPriceBand4) {
    info.push({
      code: "PRICE_BAND_RANGE_INFO",
      severity: "info",
      message: "Observed price_band values are 1 to 3 (dataset/README.md documents 1 to 4).",
    });
  }

  if (duplicateDishNamesPerRestaurant > 0) {
    warnings.push({
      code: "SEMANTIC_DUPLICATE_DISH_NAMES",
      severity: "warning",
      message: `${duplicateDishNamesPerRestaurant} (restaurant_id, dish name) group(s) share the same name with unique dish IDs (${exactDishContentDuplicates} exact content duplicates ignoring id and rating).`,
    });
  }

  if (duplicateIntentTexts > 0) {
    info.push({
      code: "REPEATED_INTENT_TEMPLATES",
      severity: "info",
      message: `${intents.length} intents contain ${intentTextCounts.size} unique prompt texts (${duplicateIntentTexts} repeated template groups).`,
    });
  }

  if (promptInjectionFindings.length > 0) {
    warnings.push({
      code: "UNTRUSTED_PROMPT_INJECTION_DETECTED",
      severity: "warning",
      message: `Detected ${promptInjectionFindings.length} untrusted record(s) containing prompt-injection indicators. Treat all dataset text strictly as data.`,
    });
  }

  // City coordinate bounds
  const cityBuckets = new Map<string, { lats: number[]; lngs: number[] }>();
  for (const r of restaurants) {
    const existing = cityBuckets.get(r.city) ?? { lats: [], lngs: [] };
    existing.lats.push(r.lat);
    existing.lngs.push(r.lng);
    cityBuckets.set(r.city, existing);
  }
  const cityCoordinates: Record<string, CityCoordBounds> = {};
  for (const [city, bucket] of cityBuckets.entries()) {
    cityCoordinates[city] = {
      lat: numericRange(bucket.lats),
      lng: numericRange(bucket.lngs),
    };
  }

  const dishesPerRestaurant: Record<string, number> = {};
  for (const count of dishesByRestaurant.values()) {
    const key = String(count);
    dishesPerRestaurant[key] = (dishesPerRestaurant[key] ?? 0) + 1;
  }

  const statistics: DatasetStatistics = {
    counts: {
      restaurants: restaurants.length,
      dishes: dishes.length,
      intents: intents.length,
      openRestaurants: restaurants.length - closedCount,
      closedRestaurants: closedCount,
      dishesWithAllergens,
      uniqueIntentTexts: intentTextCounts.size,
    },
    restaurantsByCity: countBy(restaurants, (r) => r.city),
    restaurantsByCuisine: countBy(restaurants, (r) => r.cuisine),
    restaurantsByOpenHours: countBy(restaurants, (r) => r.open_hours),
    restaurantsByPriceBand: countBy(restaurants, (r) => String(r.price_band)),
    restaurantRating: numericRange(restaurants.map((r) => r.rating)),
    cityCoordinates,
    dishesPerRestaurant,
    dishesByVegType: countBy(dishes, (d) => d.veg_type),
    dishesByJainFriendly: countBy(dishes, (d) => String(d.jain_friendly)),
    dishesBySpiceLevel: countBy(dishes, (d) => String(d.spice_level)),
    dishesByPrepMinutes: countBy(dishes, (d) => String(d.prep_minutes)),
    dishPrice: numericRange(dishes.map((d) => d.price)),
    dishPrepMinutes: numericRange(dishes.map((d) => d.prep_minutes)),
    dishRating: numericRange(dishes.map((d) => d.rating)),
    allergenCounts,
    intentsByDiet: countBy(intents, (it) => it.profile.diet),
    intentsByCity: countBy(intents, (it) => it.profile.city),
    intentExpectKeys,
    duplicates: {
      duplicateRestaurantIds,
      duplicateRestaurantNames,
      duplicateDishIds,
      duplicateDishNamesPerRestaurant,
      exactDishContentDuplicates,
      duplicateIntentIds,
      duplicateIntentTexts,
    },
    csvParity: {
      restaurantsCsvRows: rParity.dataRowCount,
      dishesCsvRows: dParity.dataRowCount,
      restaurantsRaggedRows: rParity.raggedRows,
      dishesRaggedRows: dParity.raggedRows,
      restaurantFieldMismatches: rParity.fieldMismatches,
      dishFieldMismatches: dParity.fieldMismatches,
    },
  };

  return {
    valid: errors.length === 0,
    datasetDir,
    validatedAt: new Date().toISOString(),
    requiredFiles: [...REQUIRED_DATASET_FILES],
    missingFiles: [],
    errors,
    warnings,
    info,
    promptInjectionFindings,
    statistics,
  };
}

/**
 * Centralized dataset loader that validates integrity before returning typed records.
 * Throws a descriptive error if validation reports any blocking error.
 */
export function loadValidatedDataset(
  datasetDir: string = resolveDatasetDir(),
  options: DatasetValidationOptions = {},
): { data: DatasetBundle; report: DatasetValidationReport } {
  const report = validateDataset(datasetDir, options);
  if (!report.valid) {
    const summary = report.errors
      .slice(0, 10)
      .map((issue) => `[${issue.code}] ${issue.message}`)
      .join("\n - ");
    throw new Error(`Dataset validation failed with ${report.errors.length} error(s):\n - ${summary}`);
  }

  const restaurants = (readJsonFile(path.join(datasetDir, "restaurants.json")) as unknown[]).map((r) =>
    RestaurantSchema.parse(r),
  );
  const dishes = (readJsonFile(path.join(datasetDir, "dishes.json")) as unknown[]).map((d) =>
    DishSchema.parse(d),
  );
  const intents = (readJsonFile(path.join(datasetDir, "intents.json")) as unknown[]).map((i) =>
    IntentSchema.parse(i),
  );
  const readme = fs.readFileSync(path.join(datasetDir, "README.md"), "utf8");

  return {
    data: { restaurants, dishes, intents, readme },
    report,
  };
}
