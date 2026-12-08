import { categories } from '@/data/categories';
import { normalizeCategoryInput } from './excelCatalogUtils';
import { slugify } from './utils';

export interface ExtractedProductDraft {
  name: string;
  brand: string;
  category: string;
  subcategory: string;
  sellingMode: 'PACKAGED' | 'LOOSE';
  weight: string;
  unit: string;
  mrp: number;
  sellingPrice: number;
  description: string;
  searchKeywords: string[];
  confidenceNote?: string;
}

export function normalizeExtractedUnit(rawUnit: unknown): string {
  const u = String(rawUnit || '').trim().toLowerCase();
  if (!u) return 'pc';
  if (['g', 'gm', 'gms', 'gram', 'grams'].includes(u)) return 'g';
  if (['kg', 'kgs', 'kilogram', 'kilograms'].includes(u)) return 'kg';
  if (['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres'].includes(u)) return 'ml';
  if (['l', 'lt', 'ltr', 'ltrs', 'liter', 'liters', 'litre', 'litres'].includes(u)) return 'L';
  if (['pc', 'pcs', 'piece', 'pieces', 'unit', 'units'].includes(u)) return 'pc';
  if (['pack', 'packs', 'pkt', 'pkts', 'packet', 'packets', 'pouch', 'sachet'].includes(u)) return 'pack';
  if (['dozen', 'doz'].includes(u)) return 'dozen';
  if (['box', 'boxes', 'tin', 'jar', 'bottle'].includes(u)) return u === 'boxes' ? 'box' : u;
  return String(rawUnit).trim();
}

export function extractJsonFromModelText(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('AI returned an empty response.');
  }

  // Strip ```json ... ``` fences if present
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;

  // Find outer JSON object boundaries
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('Could not find JSON object in AI response.');
  }

  const jsonSlice = candidate.slice(firstBrace, lastBrace + 1);
  const parsed = JSON.parse(jsonSlice);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('AI response JSON is not an object.');
  }
  return parsed as Record<string, unknown>;
}

export function parseMoneyNumber(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val >= 0 ? Math.round(val * 100) / 100 : 0;
  }
  const cleaned = String(val ?? '')
    .replace(/[₹,\s]/g, '')
    .replace(/^rs\.?/i, '')
    .replace(/^inr/i, '')
    .trim();
  const num = parseFloat(cleaned);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : 0;
}

export function normalizeSubcategory(
  rawSubcategory: unknown,
  existingSubcategories: string[] = []
): string {
  const cleaned = String(rawSubcategory || '').trim();
  if (!cleaned) return '';

  // 1. Exact case-insensitive match
  const exact = existingSubcategories.find(
    (s) => s.trim().toLowerCase() === cleaned.toLowerCase()
  );
  if (exact) return exact;

  // 2. Slug match (e.g. "Sunflower Oil" -> "sunflower-oil", "Chana Dal" -> "chana-dal")
  const rawSlug = slugify(cleaned);
  if (rawSlug) {
    const slugMatch = existingSubcategories.find((s) => slugify(s) === rawSlug);
    if (slugMatch) return slugMatch;
  }

  // 3. Match dominant store style (slug-style if existing subcategories have no spaces / are lowercase)
  if (existingSubcategories.length > 0) {
    const slugStyledCount = existingSubcategories.filter(
      (s) => s === s.toLowerCase() && !s.includes(' ')
    ).length;
    if (slugStyledCount >= existingSubcategories.length / 2 && rawSlug) {
      return rawSlug;
    }
  }

  return cleaned;
}

export function normalizeExtractedProduct(
  raw: Record<string, unknown>,
  existingSubcategories: string[] = []
): ExtractedProductDraft {
  const name = String(raw.name || '').trim() || 'Unnamed Product';
  const brand = String(raw.brand || '').trim();

  const rawCategory = String(raw.category || '').trim();
  const category = normalizeCategoryInput(rawCategory) || 'other';

  const subcategory = normalizeSubcategory(raw.subcategory, existingSubcategories);

  const rawMode = String(raw.sellingMode || 'PACKAGED').trim().toUpperCase();
  const sellingMode: 'PACKAGED' | 'LOOSE' = rawMode === 'LOOSE' ? 'LOOSE' : 'PACKAGED';

  // Extract weight cleanly (handle cases like "500g" or "1 L" if model puts unit inside weight)
  let weightStr = String(raw.weight ?? '').trim();
  let unitStr = normalizeExtractedUnit(raw.unit);

  const combinedMatch = weightStr.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]+)$/);
  if (combinedMatch) {
    weightStr = combinedMatch[1];
    if (!raw.unit || String(raw.unit).trim() === '') {
      unitStr = normalizeExtractedUnit(combinedMatch[2]);
    }
  }
  if (!weightStr) weightStr = '1';

  let mrp = parseMoneyNumber(raw.mrp);
  let sellingPrice = parseMoneyNumber(raw.sellingPrice);

  if (mrp > 0 && sellingPrice <= 0) {
    sellingPrice = mrp;
  } else if (sellingPrice > 0 && mrp <= 0) {
    mrp = sellingPrice;
  }

  const description = String(raw.description || '').trim();

  let searchKeywords: string[] = [];
  if (Array.isArray(raw.searchKeywords)) {
    searchKeywords = raw.searchKeywords.map((k) => String(k).trim()).filter(Boolean);
  } else if (typeof raw.searchKeywords === 'string') {
    searchKeywords = raw.searchKeywords
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
  }

  const confidenceNote = raw.confidenceNote ? String(raw.confidenceNote).trim() : undefined;

  return {
    name,
    brand,
    category,
    subcategory,
    sellingMode,
    weight: weightStr,
    unit: unitStr,
    mrp,
    sellingPrice,
    description,
    searchKeywords,
    confidenceNote,
  };
}

export function buildProductExtractionPrompt(
  existingSubcategories: string[] = [],
  hintName?: string
): string {
  const categoryListText = categories.map((c) => `- "${c.id}" (${c.name})`).join('\n');
  const uniqueSubcats = Array.from(new Set(existingSubcategories.map((s) => s.trim()).filter(Boolean)));
  const subcatHint =
    uniqueSubcats.length > 0
      ? `You MUST pick an exact match from this existing store subcategories list whenever one fits (keep exact spelling and lowercase/hyphen format): ${uniqueSubcats.join(', ')}. Only if NONE of them fit, create a short new subcategory matching the same format.`
      : 'Provide a short lowercase slug-style subcategory (e.g., "sunflower-oil", "atta", "tea").';

  return `You are a product catalog assistant for an Indian kirana / grocery store ("Pavan Sai Kirana General Store").
Inspect the provided product package image(s)${hintName ? ` (Admin hint: "${hintName}")` : ''} and use Indian retail product knowledge / web lookup if needed to extract accurate catalog details.

Return ONLY a valid JSON object (no extra commentary) with these exact keys:
{
  "name": "Clean product name WITHOUT weight/pack size (e.g., 'Freedom Refined Sunflower Oil', 'Aashirvaad Shudh Chakki Atta', 'Brooke Bond Red Label Tea')",
  "brand": "Brand name (e.g., 'Freedom', 'Aashirvaad', 'Brooke Bond')",
  "category": "MUST be one of the exact category IDs listed below",
  "subcategory": "Short subcategory",
  "sellingMode": "PACKAGED or LOOSE (use PACKAGED for sealed pouches/boxes/bottles)",
  "weight": "Numeric weight/volume ONLY as string (e.g., '1', '500', '250')",
  "unit": "One of: g, kg, ml, L, pc, pack, dozen, box",
  "mrp": 0,
  "sellingPrice": 0,
  "description": "1 short helpful sentence describing the product",
  "searchKeywords": ["keyword1", "keyword2", "telugu or common Indian alternate terms if applicable"],
  "confidenceNote": "Short note if MRP or weight was not visible in the image and had to be estimated or left 0"
}

Allowed category IDs (pick the single best match):
${categoryListText}

Subcategory rule:
${subcatHint}

Pricing rules:
- If MRP (₹) is printed on the box/pouch (or known reliably for this exact pack size in India), set "mrp" to that number (e.g. 145).
- If you cannot reliably confirm the MRP from the image or lookup, set "mrp": 0 and explain in "confidenceNote".
- Set "sellingPrice" equal to "mrp" unless a clear discounted offer price is shown.
- Never include ₹ symbols in numeric fields.`;
}
