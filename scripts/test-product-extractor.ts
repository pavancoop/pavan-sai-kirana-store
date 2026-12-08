import assert from 'node:assert/strict';
import {
  buildProductExtractionPrompt,
  extractJsonFromModelText,
  normalizeExtractedProduct,
  normalizeExtractedUnit,
} from '../src/lib/productExtractorUtils';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  console.log(`PASS: ${name}`);
  passed++;
}

test('1. Extract JSON from markdown fenced model output', () => {
  const raw = 'Here is the product:\n```json\n{"name":"Freedom Refined Sunflower Oil","brand":"Freedom","category":"oils","weight":"1","unit":"L","mrp":145}\n```';
  const parsed = extractJsonFromModelText(raw);
  assert.equal(parsed.name, 'Freedom Refined Sunflower Oil');
  assert.equal(parsed.mrp, 145);
});

test('2. Normalize units consistently', () => {
  assert.equal(normalizeExtractedUnit('ltr'), 'L');
  assert.equal(normalizeExtractedUnit('gms'), 'g');
  assert.equal(normalizeExtractedUnit('kgs'), 'kg');
  assert.equal(normalizeExtractedUnit('milliliters'), 'ml');
  assert.equal(normalizeExtractedUnit('pcs'), 'pc');
  assert.equal(normalizeExtractedUnit('pouch'), 'pack');
});

test('3. Normalize extracted product defaults sellingPrice to MRP and validates category', () => {
  const norm = normalizeExtractedProduct({
    name: 'Aashirvaad Shudh Chakki Atta',
    brand: 'Aashirvaad',
    category: 'Packaged Foods', // display name should normalize to slug
    subcategory: 'Atta & Flour',
    sellingMode: 'PACKAGED',
    weight: '5kg',
    unit: '',
    mrp: '₹265.00',
    sellingPrice: 0,
    searchKeywords: 'atta, wheat flour, godhuma pindi',
  });

  assert.equal(norm.category, 'packaged-foods');
  assert.equal(norm.weight, '5');
  assert.equal(norm.unit, 'kg');
  assert.equal(norm.mrp, 265);
  assert.equal(norm.sellingPrice, 265);
  assert.deepEqual(norm.searchKeywords, ['atta', 'wheat flour', 'godhuma pindi']);
});

test('4. Unknown category falls back safely to other', () => {
  const norm = normalizeExtractedProduct({
    name: 'Test Item',
    category: 'NonExistentCategory',
    sellingMode: 'PACKAGED',
    weight: '250',
    unit: 'g',
    mrp: 0,
    sellingPrice: 50,
  });
  assert.equal(norm.category, 'other');
  assert.equal(norm.mrp, 50);
  assert.equal(norm.sellingPrice, 50);
});

test('5. Prompt includes predefined category IDs and existing subcategories', () => {
  const prompt = buildProductExtractionPrompt(['sunflower-oil', 'atta', 'tea'], 'Freedom Oil 1L');
  assert.ok(prompt.includes('oils'));
  assert.ok(prompt.includes('tea-coffee'));
  assert.ok(prompt.includes('sunflower-oil'));
  assert.ok(prompt.includes('Freedom Oil 1L'));
});

test('6. Subcategory snaps to existing store slug format', () => {
  const norm1 = normalizeExtractedProduct(
    { name: 'Brooke Bond Red Label', category: 'tea-coffee', subcategory: 'Tea', weight: '500', unit: 'g', mrp: 280 },
    ['tea', 'coffee', 'sunflower-oil', 'atta']
  );
  assert.equal(norm1.subcategory, 'tea');

  const norm2 = normalizeExtractedProduct(
    { name: 'Freedom Sunflower Oil', category: 'oils', subcategory: 'Sunflower Oil', weight: '1', unit: 'L', mrp: 145 },
    ['tea', 'coffee', 'sunflower-oil', 'atta']
  );
  assert.equal(norm2.subcategory, 'sunflower-oil');

  const norm3 = normalizeExtractedProduct(
    { name: 'Fruit Jam', category: 'packaged-foods', subcategory: 'Fruit Jam', weight: '500', unit: 'g', mrp: 160 },
    ['tea', 'coffee', 'sunflower-oil', 'atta']
  );
  assert.equal(norm3.subcategory, 'fruit-jam');
});

console.log(`\nALL ${passed} PRODUCT EXTRACTOR TESTS PASSED`);
