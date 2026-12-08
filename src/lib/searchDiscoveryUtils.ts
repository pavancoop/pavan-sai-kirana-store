import { categories } from '@/data/categories';
import { Product, ProductGroup } from '@/types';
import { resolveProductImage } from './imageResolver';
import { groupProductsByName } from './utils';

export interface RecentSearchEntry {
  query: string;
  thumbnailUrl?: string;
  fallbackEmoji?: string;
  updatedAt: number;
}

const RECENT_SEARCHES_KEY = 'psk_recent_searches_v1';
const MAX_RECENT_SEARCHES = 8;

export function loadRecentSearches(): RecentSearchEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is RecentSearchEntry => Boolean(item && typeof item.query === 'string' && item.query.trim()))
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

export function saveRecentSearch(entry: {
  query: string;
  thumbnailUrl?: string;
  fallbackEmoji?: string;
}): RecentSearchEntry[] {
  const cleanQuery = entry.query.trim();
  if (!cleanQuery) return loadRecentSearches();

  const existing = loadRecentSearches();
  const lower = cleanQuery.toLowerCase();
  const prevMatch = existing.find((e) => e.query.toLowerCase() === lower);

  const nextEntry: RecentSearchEntry = {
    query: cleanQuery,
    thumbnailUrl: entry.thumbnailUrl || prevMatch?.thumbnailUrl,
    fallbackEmoji: entry.fallbackEmoji || prevMatch?.fallbackEmoji || '🔍',
    updatedAt: Date.now(),
  };

  const nextList = [
    nextEntry,
    ...existing.filter((e) => e.query.toLowerCase() !== lower),
  ].slice(0, MAX_RECENT_SEARCHES);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(nextList));
    } catch {
      // Ignore storage quota errors
    }
  }

  return nextList;
}

export function clearRecentSearches(): RecentSearchEntry[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {
      // Ignore
    }
  }
  return [];
}

export function formatSubcategoryLabel(slugOrName: string): string {
  const cleaned = slugOrName.trim();
  if (!cleaned) return '';
  if (cleaned.includes(' ') && cleaned !== cleaned.toLowerCase()) {
    return cleaned;
  }
  return cleaned
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export interface SearchSuggestion {
  label: string;
  query: string;
  thumbnailUrl?: string;
  fallbackEmoji: string;
  kind: 'category' | 'subcategory' | 'product';
}

export function filterGroupsByQuery(groups: ProductGroup[], query: string): ProductGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return groups;

  return groups.filter((group) => {
    if (group.name.toLowerCase().includes(q)) return true;
    if ((group.brand || '').toLowerCase().includes(q)) return true;
    return group.variants.some((product) => {
      const fields = [
        product.category,
        product.subcategory,
        product.weight,
        product.description,
        ...(product.searchKeywords || []),
      ].map((f) => (f || '').toLowerCase());
      return fields.some((f) => f.includes(q));
    });
  });
}

export function buildSearchSuggestions(
  products: Product[],
  query: string,
  limit = 6
): SearchSuggestion[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const activeProducts = products.filter((p) => p.isActive);
  const allGroups = groupProductsByName(activeProducts);
  const matchingGroups = filterGroupsByQuery(allGroups, q);

  const suggestions: SearchSuggestion[] = [];
  const seenLabels = new Set<string>();

  const pushUnique = (s: SearchSuggestion) => {
    const key = s.label.toLowerCase();
    if (seenLabels.has(key) || suggestions.length >= limit) return;
    seenLabels.add(key);
    suggestions.push(s);
  };

  // 1. Exact/broad query suggestion with top matched product thumbnail
  if (matchingGroups.length > 0) {
    const topImg = resolveProductImage(matchingGroups[0]);
    pushUnique({
      label: query.trim(),
      query: query.trim(),
      thumbnailUrl: topImg.type === 'image' ? topImg.src : undefined,
      fallbackEmoji: topImg.type === 'emoji' ? topImg.src : '🔍',
      kind: 'category',
    });
  }

  // 2. Matching subcategories within results (e.g. "Sunflower Oil", "Groundnut Oil")
  const subcatMap = new Map<string, ProductGroup>();
  for (const g of matchingGroups) {
    for (const v of g.variants) {
      const sub = (v.subcategory || '').trim();
      if (!sub) continue;
      const formatted = formatSubcategoryLabel(sub);
      if (!subcatMap.has(formatted.toLowerCase())) {
        subcatMap.set(formatted.toLowerCase(), g);
      }
    }
  }
  for (const [subLower, group] of subcatMap.entries()) {
    if (suggestions.length >= limit) break;
    if (!subLower.includes(q) && !group.name.toLowerCase().includes(q)) continue;
    const label = formatSubcategoryLabel(group.variants.find((v) => v.subcategory)?.subcategory || subLower);
    const img = resolveProductImage(group);
    pushUnique({
      label,
      query: label,
      thumbnailUrl: img.type === 'image' ? img.src : undefined,
      fallbackEmoji: img.type === 'emoji' ? img.src : '🛒',
      kind: 'subcategory',
    });
  }

  // 3. Matching product names
  for (const g of matchingGroups) {
    if (suggestions.length >= limit) break;
    const img = resolveProductImage(g);
    pushUnique({
      label: g.name,
      query: g.name,
      thumbnailUrl: img.type === 'image' ? img.src : undefined,
      fallbackEmoji: img.type === 'emoji' ? img.src : '🛒',
      kind: 'product',
    });
  }

  return suggestions;
}

export interface SubcategoryChip {
  key: string; // '__ALL__' or lowercase subcategory key
  label: string;
  count: number;
  thumbnailUrl?: string;
  fallbackEmoji: string;
}

export function extractSubcategoryChips(groups: ProductGroup[]): SubcategoryChip[] {
  if (groups.length === 0) return [];

  const allImg = resolveProductImage(groups[0]);
  const map = new Map<
    string,
    { label: string; rawKeys: Set<string>; count: number; repGroup: ProductGroup }
  >();

  for (const g of groups) {
    const rawSubs = Array.from(
      new Set(g.variants.map((v) => (v.subcategory || '').trim()).filter(Boolean))
    );
    for (const rawSub of rawSubs) {
      const normKey = rawSub.toLowerCase();
      const existing = map.get(normKey);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(normKey, {
          label: formatSubcategoryLabel(rawSub),
          rawKeys: new Set([normKey]),
          count: 1,
          repGroup: g,
        });
      }
    }
  }

  const subChips: SubcategoryChip[] = Array.from(map.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .map(([key, info]) => {
      const img = resolveProductImage(info.repGroup);
      return {
        key,
        label: info.label,
        count: info.count,
        thumbnailUrl: img.type === 'image' ? img.src : undefined,
        fallbackEmoji: img.type === 'emoji' ? img.src : '🛒',
      };
    });

  if (subChips.length === 0) return [];

  return [
    {
      key: '__ALL__',
      label: 'All',
      count: groups.length,
      thumbnailUrl: allImg.type === 'image' ? allImg.src : undefined,
      fallbackEmoji: allImg.type === 'emoji' ? allImg.src : '🛒',
    },
    ...subChips,
  ];
}

export function filterGroupsBySubcategory(
  groups: ProductGroup[],
  subcategoryKey: string
): ProductGroup[] {
  if (!subcategoryKey || subcategoryKey === '__ALL__') return groups;
  const target = subcategoryKey.toLowerCase();
  return groups.filter((g) =>
    g.variants.some((v) => (v.subcategory || '').trim().toLowerCase() === target)
  );
}

export interface CategoryCollageData {
  id: string;
  name: string;
  icon: string;
  totalGroups: number;
  extraCount: number;
  tiles: Array<{
    key: string;
    name: string;
    thumbnailUrl?: string;
    fallbackEmoji: string;
  }>;
}

export function buildCategoryCollages(products: Product[]): CategoryCollageData[] {
  const activeProducts = products.filter((p) => p.isActive);
  const activeCategories = categories
    .filter((c) => c.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return activeCategories.map((cat) => {
    const catProducts = activeProducts.filter((p) => p.category === cat.id);
    const catGroups = groupProductsByName(catProducts);

    // Prefer groups with real images for the 2x2 collage tiles
    const sortedForTiles = [...catGroups].sort((a, b) => {
      const aImg = resolveProductImage(a).type === 'image' ? 1 : 0;
      const bImg = resolveProductImage(b).type === 'image' ? 1 : 0;
      return bImg - aImg;
    });

    const tiles = sortedForTiles.slice(0, 4).map((g) => {
      const resolved = resolveProductImage(g);
      return {
        key: g.id,
        name: g.name,
        thumbnailUrl: resolved.type === 'image' ? resolved.src : undefined,
        fallbackEmoji: resolved.type === 'emoji' ? resolved.src : cat.icon,
      };
    });

    return {
      id: cat.id,
      name: cat.name,
      icon: cat.icon,
      totalGroups: catGroups.length,
      extraCount: Math.max(0, catGroups.length - 4),
      tiles,
    };
  });
}
