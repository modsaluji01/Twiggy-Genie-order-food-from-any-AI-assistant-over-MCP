import { resolveDatasetDir, validateDataset } from "../packages/shared/dist/dataset.js";
import { scanUntrustedText } from "../packages/security/dist/index.js";

const asJson = process.argv.includes("--json");
const datasetDir = resolveDatasetDir(process.cwd());

const report = validateDataset(datasetDir, {
  textScanner: scanUntrustedText,
});

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.valid ? 0 : 1);
}

if (!report.valid) {
  console.error("Dataset validation FAILED.");
  if (report.missingFiles.length > 0) {
    console.error("Missing required files:");
    for (const file of report.missingFiles) console.error(` - ${file}`);
  }
  for (const error of report.errors.slice(0, 30)) {
    console.error(` [ERROR:${error.code}] ${error.message}`);
  }
  if (report.errors.length > 30) {
    console.error(` ...and ${report.errors.length - 30} more error(s).`);
  }
  process.exit(1);
}

const stats = report.statistics;
console.log("Dataset validation PASSED (0 blocking errors).");
if (stats) {
  console.log(`Restaurants: ${stats.counts.restaurants} (${stats.counts.openRestaurants} open, ${stats.counts.closedRestaurants} closed)`);
  console.log(`Dishes:      ${stats.counts.dishes} (${stats.counts.dishesWithAllergens} with allergens, price INR ${stats.dishPrice.min}-${stats.dishPrice.max}, avg ${stats.dishPrice.avg})`);
  console.log(`Intents:     ${stats.counts.intents} (${stats.counts.uniqueIntentTexts} unique prompt texts)`);
  console.log(`Cities:      ${Object.keys(stats.restaurantsByCity).join(", ")}`);
  console.log(`CSV parity:  restaurants=${stats.csvParity.restaurantFieldMismatches} mismatches, dishes=${stats.csvParity.dishFieldMismatches} mismatches`);
  console.log(`Duplicates:  IDs=0 | (restaurant, dish name) groups=${stats.duplicates.duplicateDishNamesPerRestaurant} | exact dish dupes=${stats.duplicates.exactDishContentDuplicates}`);
}

if (report.warnings.length > 0) {
  console.log(`\nWarnings (${report.warnings.length}):`);
  for (const warning of report.warnings) {
    console.log(` - [${warning.code}] ${warning.message}`);
  }
}

if (report.promptInjectionFindings.length > 0) {
  console.log(`\nPrompt-injection audit findings (treated strictly as untrusted data):`);
  for (const finding of report.promptInjectionFindings) {
    const labels = finding.indicators.map((i) => i.patternId).join(", ");
    console.log(` - ${finding.recordId} ${finding.recordLabel}: [${labels}]`);
  }
}

if (report.info.length > 0) {
  console.log(`\nNotes (${report.info.length}):`);
  for (const note of report.info) {
    console.log(` - [${note.code}] ${note.message}`);
  }
}
