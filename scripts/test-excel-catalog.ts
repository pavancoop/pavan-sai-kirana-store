import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {
  buildCatalogImportPreview,
  normalizeCategoryInput,
  productToExcelRowValues,
} from '../src/lib/excelCatalogUtils';
import { generateCatalogWorkbookBuffer } from '../src/lib/excelCatalogService';
import { Product } from '../src/types';

function makeProduct(overrides: Partial<Product>): Product {
  return {
    id: 'prod_1',
    name: 'Aashirvaad Atta',
    brand: 'Aashirvaad',
    category: 'packaged-foods',
    subcategory: 'Flour',
    weight: '1',
    unit: 'kg',
    sellingPrice: 75,
    mrp: 85,
    discount: 12,
    image: 'https://res.cloudinary.com/demo/image/upload/atta.jpg',
    imageUrl: 'https://res.cloudinary.com/demo/image/upload/atta.jpg',
    imageSource: 'CLOUDINARY',
    imageStatus: 'REAL_IMAGE',
    additionalImages: [],
    sellingMode: 'PACKAGED',
    stockStatus: 'in_stock',
    stockQuantity: 12,
    description: 'Whole wheat atta',
    searchKeywords: ['atta', 'flour'],
    isActive: true,
    slug: 'aashirvaad-atta-1kg',
    ...overrides,
  };
}

async function run() {
  let passed = 0;

  // 1. Category normalization (both slug and display name)
  assert.equal(normalizeCategoryInput('rice-grains'), 'rice-grains');
  assert.equal(normalizeCategoryInput('Rice & Grains'), 'rice-grains');
  assert.equal(normalizeCategoryInput('Fruits'), null);
  console.log('PASS: 1. Category normalization rejects invalid categories and accepts slug or display name');
  passed++;

  // 2. Preserve stockQuantity and imageUrl when updating via Excel
  const existing = makeProduct({});
  const preview = buildCatalogImportPreview(
    [
      {
        rowNumber: 2,
        productId: 'prod_1',
        name: 'Aashirvaad Atta',
        brand: 'Aashirvaad',
        category: 'rice-grains',
        subcategory: 'Flour',
        sellingMode: 'PACKAGED',
        weight: '1',
        unit: 'kg',
        sellingPrice: 80,
        mrp: 85,
        stockStatus: 'in_stock',
        active: 'TRUE',
        imageUrl: '', // Blank in Excel should NOT wipe existing Cloudinary URL!
        description: 'Whole wheat atta',
        searchKeywords: 'atta, flour',
      },
    ],
    [existing]
  );

  assert.equal(preview.valid, true);
  assert.equal(preview.updates.length, 1);
  assert.equal(preview.updates[0].payload.stockQuantity, 12);
  assert.equal(preview.updates[0].payload.imageUrl, existing.imageUrl);
  assert.deepEqual(preview.updates[0].changedFields, ['Category', 'Selling Price']);
  console.log('PASS: 2. Updating via Excel preserves existing stockQuantity and imageUrl when blank');
  passed++;

  // 3. Reject invalid category / sellingMode / duplicate IDs
  const invalidPreview = buildCatalogImportPreview(
    [
      {
        rowNumber: 2,
        name: 'Test Item',
        category: 'InvalidCat',
        sellingMode: 'PACKAGED',
        weight: '1',
        unit: 'kg',
        sellingPrice: 50,
      },
      {
        rowNumber: 3,
        name: 'Test Item 2',
        category: 'oils',
        sellingMode: 'WRONG_MODE',
        weight: '1',
        unit: 'L',
        sellingPrice: 120,
      },
    ],
    [existing]
  );
  assert.equal(invalidPreview.valid, false);
  assert.equal(invalidPreview.errors.length, 2);
  console.log('PASS: 3. Validation catches invalid Category and Selling Mode');
  passed++;

  // 4. Unchanged exported row produces 0 updates
  const vals = productToExcelRowValues(existing);
  const noopPreview = buildCatalogImportPreview(
    [
      {
        rowNumber: 2,
        productId: String(vals[0]),
        name: String(vals[1]),
        brand: String(vals[2]),
        category: String(vals[3]),
        subcategory: String(vals[4]),
        sellingMode: String(vals[5]),
        weight: String(vals[6]),
        unit: String(vals[7]),
        sellingPrice: Number(vals[8]),
        mrp: Number(vals[9]),
        stockStatus: String(vals[10]),
        active: String(vals[11]),
        imageUrl: String(vals[12]),
        additionalImages: String(vals[13]),
        description: String(vals[14]),
        searchKeywords: String(vals[15]),
      },
    ],
    [existing]
  );
  assert.equal(noopPreview.valid, true);
  assert.equal(noopPreview.updates.length, 0);
  assert.equal(noopPreview.creates.length, 0);
  assert.equal(noopPreview.unchangedCount, 1);
  console.log('PASS: 4. Unchanged exported row is skipped with 0 updates');
  passed++;

  // 5. Generate real .xlsx workbook and verify Reference sheet + DataValidations
  const buf = await generateCatalogWorkbookBuffer([existing], 'EXPORT');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);

  const productsSheet = wb.getWorksheet('Products');
  const refSheet = wb.getWorksheet('Reference');
  assert.ok(productsSheet, 'Products sheet exists');
  assert.ok(refSheet, 'Reference sheet exists');
  assert.equal(productsSheet.rowCount, 2); // header + 1 product

  const validations = (productsSheet as ExcelJS.Worksheet & {
    dataValidations: { model: Record<string, ExcelJS.DataValidation> };
  }).dataValidations.model;
  assert.ok(Object.keys(validations).length >= 5, 'Excel data validations attached');
  console.log('PASS: 5. Generated .xlsx workbook contains Products + Reference sheets and Excel dropdown validations');
  passed++;

  console.log(`\nALL ${passed} EXCEL CATALOG TESTS PASSED`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
