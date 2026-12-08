import assert from 'node:assert/strict';
import {
  buildCategoryCollages,
  buildSearchSuggestions,
  extractSubcategoryChips,
  filterGroupsByQuery,
  filterGroupsBySubcategory,
  formatSubcategoryLabel,
} from '../src/lib/searchDiscoveryUtils';
import { groupProductsByName } from '../src/lib/utils';
import { Product } from '../src/types';

function makeProduct(overrides: Partial<Product>): Product {
  return {
    id: 'p1',
    name: 'Freedom Refined Sunflower Oil',
    brand: 'Freedom',
    category: 'oils',
    subcategory: 'sunflower-oil',
    weight: '1',
    unit: 'L',
    sellingPrice: 172,
    mrp: 215,
    discount: 20,
    image: '',
    imageUrl: 'https://res.cloudinary.com/demo/image/upload/freedom.jpg',
    imageStatus: 'REAL_IMAGE',
    sellingMode: 'PACKAGED',
    stockStatus: 'in_stock',
    stockQuantity: 10,
    description: '',
    searchKeywords: ['oil', 'vanta nune'],
    isActive: true,
    slug: 'freedom-oil-1l',
    ...overrides,
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  console.log(`PASS: ${name}`);
  passed++;
}

const sampleProducts: Product[] = [
  makeProduct({ id: 'p1', name: 'Freedom Refined Sunflower Oil', category: 'oils', subcategory: 'sunflower-oil' }),
  makeProduct({ id: 'p2', name: 'Gold Drop Sunflower Oil', category: 'oils', subcategory: 'sunflower-oil' }),
  makeProduct({ id: 'p3', name: 'Nuvvula Oil', category: 'oils', subcategory: 'sesame-oil', imageUrl: '', imageStatus: 'GENERATED_PLACEHOLDER' }),
  makeProduct({ id: 'p4', name: 'Pooja Deepam Oil', category: 'oils', subcategory: 'pooja-oil', imageUrl: '', imageStatus: 'GENERATED_PLACEHOLDER' }),
  makeProduct({ id: 'p5', name: 'Groundnut Oil', category: 'oils', subcategory: 'groundnut-oil', imageUrl: '', imageStatus: 'GENERATED_PLACEHOLDER' }),
  makeProduct({ id: 'p6', name: 'Sona Masoori Rice', category: 'rice-grains', subcategory: 'rice', searchKeywords: ['rice', 'biyyam'] }),
];

test('1. formatSubcategoryLabel formats slugs cleanly', () => {
  assert.equal(formatSubcategoryLabel('sunflower-oil'), 'Sunflower Oil');
  assert.equal(formatSubcategoryLabel('tea'), 'Tea');
});

test('2. buildCategoryCollages builds 2x2 tiles + extraCount', () => {
  const collages = buildCategoryCollages(sampleProducts);
  const oils = collages.find((c) => c.id === 'oils')!;
  assert.equal(oils.totalGroups, 5);
  assert.equal(oils.extraCount, 1); // 5 - 4
  assert.equal(oils.tiles.length, 4);
  // Real-image groups sorted first for collage tiles
  assert.ok(oils.tiles[0].thumbnailUrl);
});

test('3. buildSearchSuggestions generates intent + subcategory + product suggestions', () => {
  const suggestions = buildSearchSuggestions(sampleProducts, 'oil');
  assert.ok(suggestions.length >= 3);
  assert.equal(suggestions[0].query, 'oil');
  assert.ok(suggestions.some((s) => s.kind === 'subcategory' && s.label === 'Sunflower Oil'));
});

test('4. extractSubcategoryChips & filterGroupsBySubcategory filter oil results cleanly', () => {
  const groups = filterGroupsByQuery(groupProductsByName(sampleProducts), 'oil');
  const chips = extractSubcategoryChips(groups);
  assert.equal(chips[0].key, '__ALL__');
  assert.equal(chips[0].count, 5);
  assert.ok(chips.some((c) => c.key === 'sunflower-oil' && c.count === 2));

  const filtered = filterGroupsBySubcategory(groups, 'sunflower-oil');
  assert.equal(filtered.length, 2);
});

console.log(`\nALL ${passed} SEARCH DISCOVERY TESTS PASSED`);
