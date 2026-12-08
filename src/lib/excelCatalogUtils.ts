import { categories } from '@/data/categories';
import { Product } from '@/types';
import { calculateDiscount, slugify } from './utils';

export const EXCEL_CATALOG_HEADERS = [
  'Product ID',
  'Name',
  'Brand',
  'Category',
  'Subcategory',
  'Selling Mode',
  'Weight',
  'Unit',
  'Selling Price',
  'MRP',
  'Stock Status',
  'Active',
  'Image URL',
  'Additional Images',
  'Description',
  'Search Keywords',
] as const;

export const ALLOWED_SELLING_MODES = ['PACKAGED', 'LOOSE'] as const;
export const ALLOWED_STOCK_STATUSES = ['in_stock', 'low_stock', 'out_of_stock'] as const;
export const ALLOWED_UNITS = ['g', 'kg', 'ml', 'L', 'pc', 'pack', 'dozen', 'box'] as const;

const CATEGORY_BY_LOWER = new Map<string, string>();
for (const c of categories) {
  CATEGORY_BY_LOWER.set(c.id.toLowerCase(), c.id);
  CATEGORY_BY_LOWER.set(c.name.toLowerCase(), c.id);
}

export function normalizeCategoryInput(raw: string): string | null {
  const cleaned = String(raw || '').trim().toLowerCase();
  if (!cleaned) return null;
  return CATEGORY_BY_LOWER.get(cleaned) || null;
}

export function generateProductSlug(name: string, weight: string): string {
  const baseSlug = slugify(name);
  const weightSlug = String(weight || '1')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  return `${baseSlug}-${weightSlug || '1'}`;
}

export interface RawCatalogRow {
  rowNumber: number;
  productId?: string;
  name?: string;
  brand?: string;
  category?: string;
  subcategory?: string;
  sellingMode?: string;
  weight?: string;
  unit?: string;
  sellingPrice?: string | number;
  mrp?: string | number;
  stockStatus?: string;
  active?: string | boolean | number;
  imageUrl?: string;
  additionalImages?: string;
  description?: string;
  searchKeywords?: string;
}

export interface CatalogImportChange {
  rowNumber: number;
  action: 'CREATE' | 'UPDATE' | 'UNCHANGED';
  existingId?: string;
  slug: string;
  name: string;
  variantLabel: string;
  changedFields: string[];
  payload: Omit<Product, 'id'>;
}

export interface CatalogImportPreview {
  valid: boolean;
  errors: string[];
  creates: CatalogImportChange[];
  updates: CatalogImportChange[];
  unchangedCount: number;
}

function parseKeywords(raw: string | undefined): string[] {
  if (!raw) return [];
  return String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseImageList(raw: string | undefined): string[] {
  if (!raw) return [];
  return String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseActiveFlag(raw: string | boolean | number | undefined, fallback: boolean): boolean | null {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  if (typeof raw === 'boolean') return raw;
  const s = String(raw).trim().toLowerCase();
  if (['true', '1', 'yes', 'active'].includes(s)) return true;
  if (['false', '0', 'no', 'inactive', 'hidden'].includes(s)) return false;
  return null;
}

function arraysEqual(a: string[] | undefined, b: string[] | undefined): boolean {
  const left = a || [];
  const right = b || [];
  if (left.length !== right.length) return false;
  return left.every((v, i) => v === right[i]);
}

export function productToExcelRowValues(product: Product): (string | number | boolean)[] {
  return [
    product.id,
    product.name || '',
    product.brand || '',
    product.category || 'other',
    product.subcategory || '',
    product.sellingMode || 'PACKAGED',
    product.weight || '1',
    product.unit || 'pc',
    product.sellingPrice ?? 0,
    product.mrp ?? 0,
    product.stockStatus || 'in_stock',
    product.isActive !== false ? 'TRUE' : 'FALSE',
    product.imageUrl || product.image || '',
    (product.additionalImages || []).join(', '),
    product.description || '',
    (product.searchKeywords || []).join(', '),
  ];
}

export function buildCatalogImportPreview(
  rows: RawCatalogRow[],
  existingProducts: Product[]
): CatalogImportPreview {
  const byId = new Map<string, Product>();
  const bySlug = new Map<string, Product>();
  for (const p of existingProducts) {
    byId.set(p.id, p);
    if (p.slug) bySlug.set(p.slug, p);
  }

  const errors: string[] = [];
  const creates: CatalogImportChange[] = [];
  const updates: CatalogImportChange[] = [];
  let unchangedCount = 0;

  const seenTargets = new Set<string>();

  for (const row of rows) {
    const rNum = row.rowNumber;
    const rawId = String(row.productId || '').trim();
    const name = String(row.name || '').trim();

    // Skip completely empty rows
    if (!rawId && !name && !row.category && (row.sellingPrice === undefined || String(row.sellingPrice).trim() === '')) {
      continue;
    }

    if (!name) {
      errors.push(`Row ${rNum}: Missing required 'Name'.`);
      continue;
    }

    const weight = String(row.weight ?? '').trim() || '1';
    const unit = String(row.unit ?? '').trim() || 'pc';
    const generatedSlug = generateProductSlug(name, weight);

    let existing: Product | undefined;
    if (rawId) {
      existing = byId.get(rawId);
      if (!existing) {
        errors.push(`Row ${rNum}: Unknown Product ID "${rawId}". Clear Product ID to create a new product.`);
        continue;
      }
    } else {
      existing = bySlug.get(generatedSlug);
    }

    const targetDedupKey = existing ? `id:${existing.id}` : `slug:${generatedSlug}`;
    if (seenTargets.has(targetDedupKey)) {
      errors.push(`Row ${rNum}: Duplicate product "${name} (${weight} ${unit})" in this file.`);
      continue;
    }
    seenTargets.add(targetDedupKey);

    // Category validation
    const rawCategory = String(row.category || '').trim();
    const normalizedCategory = rawCategory
      ? normalizeCategoryInput(rawCategory)
      : existing?.category || null;

    if (!normalizedCategory) {
      errors.push(
        `Row ${rNum}: Invalid Category "${rawCategory}". Use a predefined category ID/name (e.g. rice-grains, dal-pulses, oils, fresh-produce).`
      );
      continue;
    }

    // Selling Mode validation
    const rawMode = String(row.sellingMode || '').trim().toUpperCase();
    let sellingMode: 'PACKAGED' | 'LOOSE';
    if (!rawMode) {
      sellingMode = existing?.sellingMode || 'PACKAGED';
    } else if (rawMode === 'PACKAGED' || rawMode === 'LOOSE') {
      sellingMode = rawMode;
    } else {
      errors.push(`Row ${rNum}: Invalid Selling Mode "${row.sellingMode}". Must be PACKAGED or LOOSE.`);
      continue;
    }

    // Selling Price & MRP
    const rawSellingStr = String(row.sellingPrice ?? '').trim();
    const sellingPrice = rawSellingStr !== '' ? Number(rawSellingStr) : existing?.sellingPrice ?? NaN;
    if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
      errors.push(`Row ${rNum}: Invalid Selling Price "${row.sellingPrice}".`);
      continue;
    }

    const rawMrpStr = String(row.mrp ?? '').trim();
    const mrp = rawMrpStr !== '' ? Number(rawMrpStr) : existing?.mrp ?? sellingPrice;
    if (!Number.isFinite(mrp) || mrp < 0) {
      errors.push(`Row ${rNum}: Invalid MRP "${row.mrp}".`);
      continue;
    }

    // Stock Status
    const rawStockStatus = String(row.stockStatus || '').trim().toLowerCase();
    let stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock';
    if (!rawStockStatus) {
      stockStatus = existing?.stockStatus || 'in_stock';
    } else if (
      rawStockStatus === 'in_stock' ||
      rawStockStatus === 'low_stock' ||
      rawStockStatus === 'out_of_stock'
    ) {
      stockStatus = rawStockStatus;
    } else {
      errors.push(
        `Row ${rNum}: Invalid Stock Status "${row.stockStatus}". Must be in_stock, low_stock, or out_of_stock.`
      );
      continue;
    }

    // Active flag
    const isActive = parseActiveFlag(row.active, existing ? existing.isActive : true);
    if (isActive === null) {
      errors.push(`Row ${rNum}: Invalid Active value "${row.active}". Must be TRUE or FALSE.`);
      continue;
    }

    const brand = row.brand !== undefined ? String(row.brand).trim() : existing?.brand || '';
    const subcategory =
      row.subcategory !== undefined ? String(row.subcategory).trim() : existing?.subcategory || '';
    const description =
      row.description !== undefined ? String(row.description).trim() : existing?.description || '';
    const searchKeywords =
      row.searchKeywords !== undefined
        ? parseKeywords(row.searchKeywords)
        : existing?.searchKeywords || [];

    // Preserve existing image if cell is left blank on update
    const rawImageUrl = String(row.imageUrl || '').trim();
    const finalImageUrl = rawImageUrl || existing?.imageUrl || existing?.image || '';
    const finalImageSource = rawImageUrl
      ? rawImageUrl.includes('res.cloudinary.com')
        ? 'CLOUDINARY'
        : 'EXTERNAL_URL'
      : existing?.imageSource || (finalImageUrl ? 'EXTERNAL_URL' : 'GENERATED');
    const finalImageStatus = finalImageUrl
      ? existing?.imageStatus || 'REAL_IMAGE'
      : 'GENERATED_PLACEHOLDER';

    const rawAdditional = row.additionalImages;
    const additionalImages =
      rawAdditional !== undefined && String(rawAdditional).trim() !== ''
        ? parseImageList(rawAdditional)
        : existing?.additionalImages || [];

    const discount = calculateDiscount(mrp, sellingPrice);
    const finalSlug = existing?.slug || generatedSlug;

    const payload: Omit<Product, 'id'> = {
      name,
      brand,
      category: normalizedCategory,
      subcategory,
      weight,
      unit,
      sellingPrice,
      mrp,
      discount,
      image: finalImageUrl,
      imageUrl: finalImageUrl,
      imageSource: finalImageSource,
      imageStatus: finalImageStatus,
      imageUpdatedAt: existing?.imageUpdatedAt || Date.now(),
      additionalImages,
      sellingMode,
      stockStatus,
      stockQuantity: existing ? existing.stockQuantity : 0, // Never reset existing stock
      description,
      searchKeywords,
      isActive,
      slug: finalSlug,
    };

    if (!existing) {
      creates.push({
        rowNumber: rNum,
        action: 'CREATE',
        slug: finalSlug,
        name,
        variantLabel: `${weight} ${unit}`,
        changedFields: ['New Product'],
        payload,
      });
      continue;
    }

    const changedFields: string[] = [];
    if ((existing.name || '') !== payload.name) changedFields.push('Name');
    if ((existing.brand || '') !== payload.brand) changedFields.push('Brand');
    if ((existing.category || '') !== payload.category) changedFields.push('Category');
    if ((existing.subcategory || '') !== payload.subcategory) changedFields.push('Subcategory');
    if ((existing.sellingMode || 'PACKAGED') !== payload.sellingMode) changedFields.push('Selling Mode');
    if (String(existing.weight || '') !== payload.weight) changedFields.push('Weight');
    if ((existing.unit || '') !== payload.unit) changedFields.push('Unit');
    if (existing.sellingPrice !== payload.sellingPrice) changedFields.push('Selling Price');
    if (existing.mrp !== payload.mrp) changedFields.push('MRP');
    if ((existing.stockStatus || 'in_stock') !== payload.stockStatus) changedFields.push('Stock Status');
    if (existing.isActive !== payload.isActive) changedFields.push('Active');
    if ((existing.imageUrl || existing.image || '') !== (payload.imageUrl || '')) changedFields.push('Image URL');
    if (!arraysEqual(existing.additionalImages, payload.additionalImages)) changedFields.push('Additional Images');
    if ((existing.description || '') !== payload.description) changedFields.push('Description');
    if (!arraysEqual(existing.searchKeywords, payload.searchKeywords)) changedFields.push('Search Keywords');

    if (changedFields.length === 0) {
      unchangedCount++;
    } else {
      updates.push({
        rowNumber: rNum,
        action: 'UPDATE',
        existingId: existing.id,
        slug: finalSlug,
        name,
        variantLabel: `${weight} ${unit}`,
        changedFields,
        payload,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    creates,
    updates,
    unchangedCount,
  };
}
