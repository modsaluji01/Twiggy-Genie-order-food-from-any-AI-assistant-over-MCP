const fs = require('fs');
const r = JSON.parse(fs.readFileSync('dataset/restaurants.json', 'utf8'));
const d = JSON.parse(fs.readFileSync('dataset/dishes.json', 'utf8'));
const e = (v) => v == null ? 'NULL' : "'" + String(v).replace(/'/g, "''") + "'";
const s = ['BEGIN;'];
for (const x of r) {
  s.push(`INSERT INTO restaurants (external_id,name,city,cuisine,description,lat,lng,rating,open_hours,is_open,price_band) VALUES (${e(x.id)},${e(x.name)},${e(x.city)},${e(x.cuisine)},${e(x.description)},${x.lat},${x.lng},${x.rating},${e(x.open_hours)},${x.is_open},${e(x.price_band)}) ON CONFLICT (external_id) DO NOTHING;`);
}
for (const y of d) {
  const a = Array.isArray(y.allergens) ? 'ARRAY[' + y.allergens.map(e).join(',') + ']::text[]' : e(y.allergens);
  s.push(`INSERT INTO dishes (external_id,restaurant_id,name,veg_type,jain_friendly,spice_level,allergens,price,prep_minutes,rating) VALUES (${e(y.id)},(SELECT id FROM restaurants WHERE external_id=${e(y.restaurant_id)}),${e(y.name)},${e(y.veg_type)},${y.jain_friendly},${e(y.spice_level)},${a},${y.price},${y.prep_minutes},${y.rating}) ON CONFLICT (external_id) DO NOTHING;`);
}
s.push('COMMIT;');
fs.writeFileSync('seed.sql', s.join('\n'));
console.log('Done! seed.sql created:', r.length, 'restaurants,', d.length, 'dishes');
