import {
  Order,
  OrderItem,
  Product,
  ProductCostSummary,
  ProductGroup,
  RestockOrderItem,
  RestockOrderMode,
  RestockOrderStatus,
  StockBatch,
  StockEntryType,
  StockTrackingMode,
  StoreDepartment,
} from '@/types';

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function roundQty(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export function getGroupKeyForProduct(product: Pick<Product, 'name'>): string {
  return product.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');
}

export function formatVariantWeight(variant: Pick<Product, 'weight' | 'unit'>): string {
  const w = String(variant.weight || '').trim();
  const u = String(variant.unit || '').trim();
  if (!u) return w;
  return w.toLowerCase().includes(u.toLowerCase()) ? w : `${w} ${u}`.trim();
}

export function normalizeUnitString(weight: string, unit: string): string {
  const cleanUnit = String(unit || '').trim().toLowerCase();
  if (cleanUnit) return cleanUnit;
  const match = String(weight || '').trim().match(/[a-zA-Z]+$/);
  return match ? match[0].toLowerCase() : '';
}

export function isLiquidUnit(unitStr: string): boolean {
  const u = unitStr.toLowerCase().trim();
  return ['l', 'lt', 'ltr', 'liter', 'liters', 'litre', 'litres', 'ml', 'milliliter', 'milliliters'].includes(u);
}

export function getBulkUnitForVariants(variants: Pick<Product, 'weight' | 'unit'>[]): 'kg' | 'L' {
  if (variants.some((v) => isLiquidUnit(normalizeUnitString(v.weight, v.unit)))) {
    return 'L';
  }
  return 'kg';
}

export function parseNumericWeight(weight: string): number {
  const val = parseFloat(String(weight || '').replace(/,/g, '').trim());
  return Number.isFinite(val) && val > 0 ? val : 0;
}

export function convertQtyToBulkUnit(
  weight: string,
  unit: string,
  qty: number,
  bulkUnit: 'kg' | 'L'
): number {
  if (!Number.isFinite(qty) || qty === 0) return 0;
  const numWeight = parseNumericWeight(weight);
  if (numWeight <= 0) return roundQty(qty);

  const normUnit = normalizeUnitString(weight, unit);

  if (bulkUnit === 'kg') {
    if (['kg', 'kgs', 'kilogram', 'kilograms'].includes(normUnit)) {
      return roundQty(numWeight * qty);
    }
    if (['g', 'gm', 'gms', 'gram', 'grams'].includes(normUnit)) {
      return roundQty((numWeight / 1000) * qty);
    }
  } else {
    if (['l', 'lt', 'ltr', 'liter', 'liters', 'litre', 'litres'].includes(normUnit)) {
      return roundQty(numWeight * qty);
    }
    if (['ml', 'milliliter', 'milliliters'].includes(normUnit)) {
      return roundQty((numWeight / 1000) * qty);
    }
  }

  return roundQty(qty);
}

export interface InventoryTargetInfo {
  targetKey: string;
  trackingMode: StockTrackingMode;
  productId?: string;
  groupId: string;
  productName: string;
  variantLabel: string;
  unit: string;
  category?: string;
  mrpPerUnit?: number | null;
  sellingPricePerUnit: number | null;
}

export function getBulkSellingPricePerUnit(
  variants: Product[],
  bulkUnit: 'kg' | 'L'
): number | null {
  if (!variants.length) return null;

  const exactUnitVariant = variants.find((v) => {
    const bulkQty = convertQtyToBulkUnit(v.weight, v.unit, 1, bulkUnit);
    return Math.abs(bulkQty - 1) < 0.001;
  });

  const ref = exactUnitVariant || variants[variants.length - 1];
  const refBulkQty = convertQtyToBulkUnit(ref.weight, ref.unit, 1, bulkUnit);
  if (refBulkQty <= 0) return null;
  return roundMoney(ref.sellingPrice / refBulkQty);
}

export function getBulkMrpPerUnit(
  variants: Product[],
  bulkUnit: 'kg' | 'L'
): number | null {
  if (!variants.length) return null;

  const exactUnitVariant = variants.find((v) => {
    const bulkQty = convertQtyToBulkUnit(v.weight, v.unit, 1, bulkUnit);
    return Math.abs(bulkQty - 1) < 0.001;
  });

  const ref = exactUnitVariant || variants[variants.length - 1];
  const refBulkQty = convertQtyToBulkUnit(ref.weight, ref.unit, 1, bulkUnit);
  if (refBulkQty <= 0) return null;
  const rawMrp = Number.isFinite(ref.mrp) && ref.mrp > 0 ? ref.mrp : ref.sellingPrice;
  return roundMoney(rawMrp / refBulkQty);
}

export function getTargetInfoForVariant(
  product: Product,
  groupVariants?: Product[]
): InventoryTargetInfo {
  const groupId = getGroupKeyForProduct(product);
  const variants = groupVariants && groupVariants.length > 0 ? groupVariants : [product];

  if (product.sellingMode === 'LOOSE') {
    const bulkUnit = getBulkUnitForVariants(variants);
    return {
      targetKey: `loose:${groupId}`,
      trackingMode: 'LOOSE_BULK',
      groupId,
      productName: product.name.trim(),
      variantLabel: `Bulk (${bulkUnit})`,
      unit: bulkUnit,
      category: product.category,
      mrpPerUnit: getBulkMrpPerUnit(variants, bulkUnit),
      sellingPricePerUnit: getBulkSellingPricePerUnit(variants, bulkUnit),
    };
  }

  return {
    targetKey: `variant:${product.id}`,
    trackingMode: 'PACKAGED_VARIANT',
    productId: product.id,
    groupId,
    productName: product.name.trim(),
    variantLabel: formatVariantWeight(product),
    unit: 'pack',
    category: product.category,
    mrpPerUnit:
      Number.isFinite(product.mrp) && product.mrp > 0
        ? product.mrp
        : Number.isFinite(product.sellingPrice)
        ? product.sellingPrice
        : null,
    sellingPricePerUnit: Number.isFinite(product.sellingPrice) ? product.sellingPrice : null,
  };
}

export function getInventoryTargetsFromGroups(groups: ProductGroup[]): InventoryTargetInfo[] {
  const targets: InventoryTargetInfo[] = [];
  const seenKeys = new Set<string>();

  for (const group of groups) {
    if (group.variants.length === 0) continue;

    if (group.sellingMode === 'LOOSE' || group.variants.some((v) => v.sellingMode === 'LOOSE')) {
      const bulkUnit = getBulkUnitForVariants(group.variants);
      const targetKey = `loose:${group.id}`;
      if (!seenKeys.has(targetKey)) {
        seenKeys.add(targetKey);
        targets.push({
          targetKey,
          trackingMode: 'LOOSE_BULK',
          groupId: group.id,
          productName: group.name,
          variantLabel: `Bulk (${bulkUnit})`,
          unit: bulkUnit,
          category: group.category || group.variants[0]?.category,
          mrpPerUnit: getBulkMrpPerUnit(group.variants, bulkUnit),
          sellingPricePerUnit: getBulkSellingPricePerUnit(group.variants, bulkUnit),
        });
      }
      continue;
    }

    for (const variant of group.variants) {
      const target = getTargetInfoForVariant(variant, group.variants);
      if (!seenKeys.has(target.targetKey)) {
        seenKeys.add(target.targetKey);
        targets.push(target);
      }
    }
  }

  return targets;
}

export interface TargetLiveStockStatus {
  isTracked: boolean;
  lastBatch: StockBatch | null;
  onlineSoldSinceLastBatch: number;
  expectedOnShelf: number;
}

function doesOrderItemMatchTarget(
  item: OrderItem,
  target: Pick<InventoryTargetInfo, 'targetKey' | 'trackingMode' | 'productId' | 'groupId' | 'unit'>,
  productsById: Map<string, Product>
): { matches: boolean; qtyInTargetUnit: number } {
  if (target.trackingMode === 'PACKAGED_VARIANT') {
    if (item.productId === target.productId) {
      return { matches: true, qtyInTargetUnit: roundQty(item.quantity) };
    }
    return { matches: false, qtyInTargetUnit: 0 };
  }

  const prod = productsById.get(item.productId);
  const itemGroupId = prod
    ? getGroupKeyForProduct(prod)
    : getGroupKeyForProduct({ name: item.productName || '' });

  if (itemGroupId !== target.groupId) {
    return { matches: false, qtyInTargetUnit: 0 };
  }

  if (prod && prod.sellingMode && prod.sellingMode !== 'LOOSE') {
    return { matches: false, qtyInTargetUnit: 0 };
  }

  const bulkUnit: 'kg' | 'L' = target.unit === 'L' ? 'L' : 'kg';
  const converted = convertQtyToBulkUnit(item.weight, item.unit, item.quantity, bulkUnit);
  return { matches: true, qtyInTargetUnit: converted };
}

export function computeTargetLiveStock(
  target: Pick<InventoryTargetInfo, 'targetKey' | 'trackingMode' | 'productId' | 'groupId' | 'unit'>,
  allBatches: StockBatch[],
  orders: Order[],
  productsById: Map<string, Product>
): TargetLiveStockStatus {
  const targetBatches = allBatches
    .filter((b) => b.targetKey === target.targetKey)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  if (targetBatches.length === 0) {
    return {
      isTracked: false,
      lastBatch: null,
      onlineSoldSinceLastBatch: 0,
      expectedOnShelf: 0,
    };
  }

  const lastBatch = targetBatches[0];
  const lastBatchMs = new Date(lastBatch.createdAt).getTime();

  let onlineSoldSinceLastBatch = 0;
  for (const order of orders) {
    if (order.orderStatus === 'CANCELLED') continue;
    const orderMs = new Date(order.createdAt).getTime();
    if (!Number.isFinite(orderMs) || orderMs < lastBatchMs) continue;

    for (const item of order.items || []) {
      const { matches, qtyInTargetUnit } = doesOrderItemMatchTarget(item, target, productsById);
      if (matches) {
        onlineSoldSinceLastBatch = roundQty(onlineSoldSinceLastBatch + qtyInTargetUnit);
      }
    }
  }

  return {
    isTracked: true,
    lastBatch,
    onlineSoldSinceLastBatch,
    expectedOnShelf: roundQty(lastBatch.stockAfter - onlineSoldSinceLastBatch),
  };
}

export interface BatchCalculationInput {
  entryType: StockEntryType;
  expectedBefore: number;
  actualRemainingBefore: number;
  quantityInput: number;
  costPrice: number | null;
  previousCostPrice: number | null;
}

export interface BatchCalculationResult {
  quantityAdded: number;
  costPrice: number | null;
  totalCost: number;
  previousCostPrice: number | null;
  costChangeAmount: number | null;
  costChangePercent: number | null;
  expectedBefore: number;
  actualRemainingBefore: number;
  impliedOfflineSold: number;
  stockAfter: number;
  unloggedOnlineOrdersBefore: number;
}

export function calculateBatchPreview(input: BatchCalculationInput): BatchCalculationResult {
  const {
    entryType,
    expectedBefore,
    actualRemainingBefore,
    quantityInput,
    costPrice,
    previousCostPrice,
  } = input;

  if (!Number.isFinite(quantityInput)) {
    throw new Error('Quantity must be a valid number.');
  }

  const normalizedRemaining = Math.max(0, roundQty(Number.isFinite(actualRemainingBefore) ? actualRemainingBefore : 0));
  const normalizedExpected = roundQty(Number.isFinite(expectedBefore) ? expectedBefore : 0);
  const unloggedOnlineOrdersBefore = normalizedExpected < 0 ? roundQty(Math.abs(normalizedExpected)) : 0;

  let quantityAdded = 0;
  let finalCost: number | null = null;
  let totalCost = 0;
  let impliedOfflineSold = 0;
  let stockAfter = normalizedRemaining;
  let recordedRemainingBefore = normalizedRemaining;

  if (entryType === 'RESTOCK' || entryType === 'OPENING_STOCK') {
    if (quantityInput <= 0) {
      throw new Error('Quantity bought must be greater than 0.');
    }
    if (costPrice === null || !Number.isFinite(costPrice) || costPrice < 0) {
      throw new Error('Purchase price must be 0 or greater.');
    }
    quantityAdded = roundQty(quantityInput);
    finalCost = roundMoney(costPrice);
    totalCost = roundMoney(quantityAdded * finalCost);
    impliedOfflineSold = Math.max(0, roundQty(normalizedExpected - normalizedRemaining));
    stockAfter = roundQty(normalizedRemaining + quantityAdded);
  } else if (entryType === 'SHELF_COUNT') {
    quantityAdded = 0;
    finalCost = null;
    totalCost = 0;
    impliedOfflineSold = Math.max(0, roundQty(normalizedExpected - normalizedRemaining));
    stockAfter = normalizedRemaining;
  } else if (entryType === 'OFFLINE_SALE') {
    const soldQty = Math.abs(quantityInput);
    if (soldQty <= 0) {
      throw new Error('Offline sale quantity must be greater than 0.');
    }
    quantityAdded = -roundQty(soldQty);
    finalCost = null;
    totalCost = 0;
    recordedRemainingBefore = Math.max(0, normalizedExpected);
    impliedOfflineSold = roundQty(soldQty);
    stockAfter = Math.max(0, roundQty(normalizedExpected - soldQty));
  } else if (entryType === 'DAMAGE') {
    const dmgQty = Math.abs(quantityInput);
    if (dmgQty <= 0) {
      throw new Error('Damaged/expired quantity must be greater than 0.');
    }
    quantityAdded = -roundQty(dmgQty);
    finalCost = null;
    totalCost = 0;
    recordedRemainingBefore = Math.max(0, normalizedExpected);
    impliedOfflineSold = 0;
    stockAfter = Math.max(0, roundQty(normalizedExpected - dmgQty));
  }

  let costChangeAmount: number | null = null;
  let costChangePercent: number | null = null;
  if (finalCost !== null && previousCostPrice !== null && Number.isFinite(previousCostPrice)) {
    costChangeAmount = roundMoney(finalCost - previousCostPrice);
    if (previousCostPrice > 0) {
      costChangePercent = roundMoney((costChangeAmount / previousCostPrice) * 100);
    }
  }

  return {
    quantityAdded,
    costPrice: finalCost,
    totalCost,
    previousCostPrice: previousCostPrice !== null ? roundMoney(previousCostPrice) : null,
    costChangeAmount,
    costChangePercent,
    expectedBefore: normalizedExpected,
    actualRemainingBefore: recordedRemainingBefore,
    impliedOfflineSold,
    stockAfter,
    unloggedOnlineOrdersBefore,
  };
}

export interface SalesReportRow {
  targetKey: string;
  trackingMode: StockTrackingMode;
  productName: string;
  variantLabel: string;
  unit: string;
  purchasedQty: number;
  purchasedSpend: number;
  avgCostPrice: number | null;
  latestCostPrice: number | null;
  onlineSoldQty: number;
  onlineRevenue: number;
  offlineSoldQty: number;
  damagedQty: number;
  totalSoldQty: number;
  estTotalRevenue: number;
  estGrossProfit: number | null;
}

export function buildSalesReport(params: {
  startMs: number;
  endMs: number;
  targets: InventoryTargetInfo[];
  batches: StockBatch[];
  orders: Order[];
  productsById: Map<string, Product>;
  costSummaries: Map<string, ProductCostSummary>;
}): SalesReportRow[] {
  const { startMs, endMs, targets, batches, orders, productsById, costSummaries } = params;

  const targetByKey = new Map<string, InventoryTargetInfo>();
  for (const t of targets) {
    targetByKey.set(t.targetKey, t);
  }

  const rowsMap = new Map<
    string,
    {
      target: InventoryTargetInfo;
      purchasedQty: number;
      purchasedSpend: number;
      offlineSoldQty: number;
      damagedQty: number;
      onlineSoldQty: number;
      onlineRevenue: number;
    }
  >();

  const ensureRow = (target: InventoryTargetInfo) => {
    let row = rowsMap.get(target.targetKey);
    if (!row) {
      row = {
        target,
        purchasedQty: 0,
        purchasedSpend: 0,
        offlineSoldQty: 0,
        damagedQty: 0,
        onlineSoldQty: 0,
        onlineRevenue: 0,
      };
      rowsMap.set(target.targetKey, row);
    }
    return row;
  };

  for (const batch of batches) {
    const ms = new Date(batch.createdAt).getTime();
    if (!Number.isFinite(ms) || ms < startMs || ms > endMs) continue;

    const target: InventoryTargetInfo = targetByKey.get(batch.targetKey) || {
      targetKey: batch.targetKey,
      trackingMode: batch.trackingMode,
      productId: batch.productId,
      groupId: batch.groupId,
      productName: batch.productName,
      variantLabel: batch.variantLabel,
      unit: batch.unit,
      sellingPricePerUnit: null,
    };

    const row = ensureRow(target);
    if (batch.entryType === 'RESTOCK' || batch.entryType === 'OPENING_STOCK') {
      row.purchasedQty = roundQty(row.purchasedQty + batch.quantityAdded);
      row.purchasedSpend = roundMoney(row.purchasedSpend + batch.totalCost);
    }
    if (batch.impliedOfflineSold > 0) {
      row.offlineSoldQty = roundQty(row.offlineSoldQty + batch.impliedOfflineSold);
    }
    if (batch.entryType === 'DAMAGE') {
      row.damagedQty = roundQty(row.damagedQty + Math.abs(batch.quantityAdded));
    }
  }

  for (const order of orders) {
    if (order.orderStatus === 'CANCELLED') continue;
    const ms = new Date(order.createdAt).getTime();
    if (!Number.isFinite(ms) || ms < startMs || ms > endMs) continue;

    for (const item of order.items || []) {
      const prod = productsById.get(item.productId);
      let target: InventoryTargetInfo | undefined;

      if (prod) {
        if (prod.sellingMode === 'LOOSE') {
          const groupId = getGroupKeyForProduct(prod);
          target = targetByKey.get(`loose:${groupId}`);
        } else {
          target = targetByKey.get(`variant:${prod.id}`);
        }
      }

      if (!target) {
        const fallbackKey = `variant:${item.productId}`;
        target = targetByKey.get(fallbackKey) || {
          targetKey: fallbackKey,
          trackingMode: 'PACKAGED_VARIANT',
          productId: item.productId,
          groupId: getGroupKeyForProduct({ name: item.productName || '' }),
          productName: item.productName || 'Unknown Product',
          variantLabel: formatVariantWeight({ weight: item.weight, unit: item.unit }),
          unit: 'pack',
          sellingPricePerUnit: item.unitPrice,
        };
      }

      const row = ensureRow(target);
      const qtyInUnit =
        target.trackingMode === 'LOOSE_BULK'
          ? convertQtyToBulkUnit(item.weight, item.unit, item.quantity, target.unit === 'L' ? 'L' : 'kg')
          : roundQty(item.quantity);

      row.onlineSoldQty = roundQty(row.onlineSoldQty + qtyInUnit);
      row.onlineRevenue = roundMoney(row.onlineRevenue + (item.subtotal || item.unitPrice * item.quantity));
    }
  }

  const result: SalesReportRow[] = [];
  for (const row of rowsMap.values()) {
    const summary = costSummaries.get(row.target.targetKey);
    const avgCostPrice =
      row.purchasedQty > 0 ? roundMoney(row.purchasedSpend / row.purchasedQty) : null;
    const latestCostPrice = summary?.latestCostPrice ?? avgCostPrice;

    const totalSoldQty = roundQty(row.onlineSoldQty + row.offlineSoldQty);
    const sellingUnitPrice = row.target.sellingPricePerUnit;
    const estOfflineRevenue =
      sellingUnitPrice !== null ? roundMoney(row.offlineSoldQty * sellingUnitPrice) : 0;
    const estTotalRevenue = roundMoney(row.onlineRevenue + estOfflineRevenue);

    const referenceCost = avgCostPrice ?? latestCostPrice;
    const estGrossProfit =
      referenceCost !== null && (row.onlineRevenue > 0 || sellingUnitPrice !== null)
        ? roundMoney(estTotalRevenue - totalSoldQty * referenceCost)
        : null;

    result.push({
      targetKey: row.target.targetKey,
      trackingMode: row.target.trackingMode,
      productName: row.target.productName,
      variantLabel: row.target.variantLabel,
      unit: row.target.unit,
      purchasedQty: row.purchasedQty,
      purchasedSpend: row.purchasedSpend,
      avgCostPrice,
      latestCostPrice,
      onlineSoldQty: row.onlineSoldQty,
      onlineRevenue: row.onlineRevenue,
      offlineSoldQty: row.offlineSoldQty,
      damagedQty: row.damagedQty,
      totalSoldQty,
      estTotalRevenue,
      estGrossProfit,
    });
  }

  result.sort((a, b) => {
    if (b.totalSoldQty !== a.totalSoldQty) return b.totalSoldQty - a.totalSoldQty;
    return b.purchasedSpend - a.purchasedSpend;
  });

  return result;
}

export interface RecomputedChainResult {
  updatedBatches: StockBatch[];
  latestCostBatch: StockBatch | null;
  latestStockAfter: number;
}

export function recomputeTargetBatchChain(
  targetBatches: StockBatch[],
  orders: Order[],
  productsById: Map<string, Product>
): RecomputedChainResult {
  if (targetBatches.length === 0) {
    return {
      updatedBatches: [],
      latestCostBatch: null,
      latestStockAfter: 0,
    };
  }

  const chronological = [...targetBatches].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  const updatedBatches: StockBatch[] = [];
  let prevCostPrice: number | null = null;
  let prevBatch: StockBatch | null = null;

  for (const b of chronological) {
    let expectedBefore = 0;
    if (prevBatch) {
      const prevMs = new Date(prevBatch.createdAt).getTime();
      const currMs = new Date(b.createdAt).getTime();
      let onlineSold = 0;

      for (const order of orders) {
        if (order.orderStatus === 'CANCELLED') continue;
        const orderMs = new Date(order.createdAt).getTime();
        if (!Number.isFinite(orderMs) || orderMs < prevMs || orderMs >= currMs) continue;

        for (const item of order.items || []) {
          const { matches, qtyInTargetUnit } = doesOrderItemMatchTarget(
            item,
            {
              targetKey: b.targetKey,
              trackingMode: b.trackingMode,
              productId: b.productId,
              groupId: b.groupId,
              unit: b.unit,
            },
            productsById
          );
          if (matches) {
            onlineSold = roundQty(onlineSold + qtyInTargetUnit);
          }
        }
      }

      expectedBefore = roundQty(prevBatch.stockAfter - onlineSold);
    }

    const qtyMagnitude = b.entryType === 'SHELF_COUNT' ? 0 : Math.abs(b.quantityAdded);
    const calc = calculateBatchPreview({
      entryType: b.entryType,
      expectedBefore,
      actualRemainingBefore: b.actualRemainingBefore,
      quantityInput: qtyMagnitude,
      costPrice: b.costPrice,
      previousCostPrice: prevCostPrice,
    });

    const updated: StockBatch = {
      ...b,
      quantityAdded: calc.quantityAdded,
      costPrice: calc.costPrice,
      totalCost: calc.totalCost,
      previousCostPrice: calc.previousCostPrice,
      costChangeAmount: calc.costChangeAmount,
      costChangePercent: calc.costChangePercent,
      expectedBefore: calc.expectedBefore,
      actualRemainingBefore: calc.actualRemainingBefore,
      impliedOfflineSold: calc.impliedOfflineSold,
      stockAfter: calc.stockAfter,
      unloggedOnlineOrdersBefore: calc.unloggedOnlineOrdersBefore,
    };

    updatedBatches.push(updated);
    prevBatch = updated;
    if (updated.costPrice !== null) {
      prevCostPrice = updated.costPrice;
    }
  }

  let latestCostBatch: StockBatch | null = null;
  for (let i = updatedBatches.length - 1; i >= 0; i--) {
    if (updatedBatches[i].costPrice !== null) {
      latestCostBatch = updatedBatches[i];
      break;
    }
  }

  const latestStockAfter = updatedBatches[updatedBatches.length - 1].stockAfter;

  return {
    updatedBatches,
    latestCostBatch,
    latestStockAfter,
  };
}

export interface VariantUnitMetric {
  unitRateLabel: string | null;
  baseRate: number | null;
  isBestValue: boolean;
}

const WEIGHT_KG_UNITS = ['kg', 'kgs', 'kilogram', 'kilograms'];
const WEIGHT_G_UNITS = ['g', 'gm', 'gms', 'gram', 'grams'];
const LIQUID_L_UNITS = ['l', 'lt', 'ltr', 'liter', 'liters', 'litre', 'litres'];
const LIQUID_ML_UNITS = ['ml', 'milliliter', 'milliliters'];
const PIECE_UNITS = ['pc', 'pcs', 'piece', 'pieces', 'pouch', 'pouches', 'unit', 'units', 'tab', 'tabs', 'tablet', 'tablets', 'sachet', 'sachets'];

function formatUnitRateNumber(val: number): string {
  const rounded = Math.round(val * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Computes normalized per-unit price labels (e.g. ₹127/kg, ₹7.8/100g, ₹85/L) and marks
 * the lowest per-unit-rate in-stock variant(s) as `isBestValue` when variants differ in rate.
 */
export function computeVariantUnitMetrics(
  variants: Pick<Product, 'id' | 'weight' | 'unit' | 'sellingPrice' | 'stockStatus'>[]
): Map<string, VariantUnitMetric> {
  const result = new Map<string, VariantUnitMetric>();
  if (variants.length === 0) return result;

  type Parsed = {
    id: string;
    family: 'weight' | 'liquid' | 'piece';
    baseQty: number;
    baseRate: number;
    inStock: boolean;
  };

  const parsed: (Parsed | null)[] = variants.map((v) => {
    const qty = parseNumericWeight(v.weight);
    const norm = normalizeUnitString(v.weight, v.unit);
    if (qty <= 0 || v.sellingPrice <= 0) return null;

    if (WEIGHT_KG_UNITS.includes(norm)) {
      const grams = qty * 1000;
      return { id: v.id, family: 'weight', baseQty: grams, baseRate: v.sellingPrice / grams, inStock: v.stockStatus !== 'out_of_stock' };
    }
    if (WEIGHT_G_UNITS.includes(norm)) {
      return { id: v.id, family: 'weight', baseQty: qty, baseRate: v.sellingPrice / qty, inStock: v.stockStatus !== 'out_of_stock' };
    }
    if (LIQUID_L_UNITS.includes(norm)) {
      const ml = qty * 1000;
      return { id: v.id, family: 'liquid', baseQty: ml, baseRate: v.sellingPrice / ml, inStock: v.stockStatus !== 'out_of_stock' };
    }
    if (LIQUID_ML_UNITS.includes(norm)) {
      return { id: v.id, family: 'liquid', baseQty: qty, baseRate: v.sellingPrice / qty, inStock: v.stockStatus !== 'out_of_stock' };
    }
    if (PIECE_UNITS.includes(norm) && qty > 1) {
      return { id: v.id, family: 'piece', baseQty: qty, baseRate: v.sellingPrice / qty, inStock: v.stockStatus !== 'out_of_stock' };
    }
    return null;
  });

  const maxWeightGrams = Math.max(0, ...parsed.filter((p): p is Parsed => p?.family === 'weight').map((p) => p.baseQty));
  const maxLiquidMl = Math.max(0, ...parsed.filter((p): p is Parsed => p?.family === 'liquid').map((p) => p.baseQty));

  const validInStock = parsed.filter((p): p is Parsed => p !== null && p.inStock);
  const familiesPresent = new Set(validInStock.map((p) => p.family));
  let bestRate: number | null = null;
  if (familiesPresent.size === 1 && validInStock.length >= 2) {
    const rates = validInStock.map((p) => p.baseRate);
    const minRate = Math.min(...rates);
    const maxRate = Math.max(...rates);
    if (maxRate - minRate > 0.0001) {
      bestRate = minRate;
    }
  }

  variants.forEach((v, idx) => {
    const item = parsed[idx];
    if (!item) {
      result.set(v.id, { unitRateLabel: null, baseRate: null, isBestValue: false });
      return;
    }

    let unitRateLabel: string | null = null;
    if (item.family === 'weight') {
      if (maxWeightGrams >= 500) {
        unitRateLabel = `₹${formatUnitRateNumber(item.baseRate * 1000)}/kg`;
      } else {
        unitRateLabel = `₹${formatUnitRateNumber(item.baseRate * 100)}/100g`;
      }
    } else if (item.family === 'liquid') {
      if (maxLiquidMl >= 500) {
        unitRateLabel = `₹${formatUnitRateNumber(item.baseRate * 1000)}/L`;
      } else {
        unitRateLabel = `₹${formatUnitRateNumber(item.baseRate * 100)}/100ml`;
      }
    } else {
      unitRateLabel = `₹${formatUnitRateNumber(item.baseRate)}/pc`;
    }

    const isBestValue =
      bestRate !== null &&
      item.inStock &&
      Math.abs(item.baseRate - bestRate) <= 0.0001;

    result.set(v.id, {
      unitRateLabel,
      baseRate: item.baseRate,
      isBestValue,
    });
  });

  return result;
}

export type RestockCostInputMode = 'UNIT' | 'BOX' | 'TOTAL';

/**
 * Converts box/sheet count + pack multiplier and unit/box/total cost into effective base
 * units and per-unit purchase cost.
 */
export function resolveRestockBoxCalculation(params: {
  quantityInput: number;
  boxMultiplier: number;
  costMode: RestockCostInputMode;
  costInput: number | null;
}): {
  effectiveQuantity: number;
  effectiveUnitCost: number | null;
} {
  const mult = Number.isFinite(params.boxMultiplier) && params.boxMultiplier > 0 ? params.boxMultiplier : 1;
  const rawQty = Number.isFinite(params.quantityInput) && params.quantityInput > 0 ? params.quantityInput : 0;
  const effectiveQuantity = roundQty(rawQty * mult);

  if (params.costInput === null || !Number.isFinite(params.costInput) || params.costInput < 0) {
    return { effectiveQuantity, effectiveUnitCost: null };
  }

  if (params.costMode === 'UNIT') {
    return { effectiveQuantity, effectiveUnitCost: roundMoney(params.costInput) };
  }
  if (params.costMode === 'BOX') {
    return { effectiveQuantity, effectiveUnitCost: roundMoney(params.costInput / mult) };
  }
  if (effectiveQuantity <= 0) {
    return { effectiveQuantity, effectiveUnitCost: null };
  }
  return { effectiveQuantity, effectiveUnitCost: roundMoney(params.costInput / effectiveQuantity) };
}

const BOX_SIZE_STORAGE_PREFIX = 'psk_restock_box_size_v1:';
export const BOX_SIZE_PRESETS = [3, 6, 10, 12, 24] as const;

interface LocalBoxPrefRecord {
  hasEntry: boolean;
  value: number | null;
  updatedAtMs: number;
}

function loadLocalBoxPreferenceRecord(targetKey?: string | null): LocalBoxPrefRecord {
  if (!targetKey || typeof window === 'undefined') {
    return { hasEntry: false, value: null, updatedAtMs: 0 };
  }
  try {
    const raw = window.localStorage.getItem(`${BOX_SIZE_STORAGE_PREFIX}${targetKey}`);
    if (!raw) return { hasEntry: false, value: null, updatedAtMs: 0 };
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw) as { value?: unknown; updatedAtMs?: unknown };
      const valNum = typeof parsed.value === 'number' && Number.isFinite(parsed.value) && parsed.value > 1
        ? Math.floor(parsed.value)
        : null;
      const ts = typeof parsed.updatedAtMs === 'number' && Number.isFinite(parsed.updatedAtMs)
        ? parsed.updatedAtMs
        : 0;
      return { hasEntry: true, value: valNum, updatedAtMs: ts };
    }
    const legacy = parseInt(raw, 10);
    return {
      hasEntry: true,
      value: Number.isFinite(legacy) && legacy > 1 ? legacy : null,
      updatedAtMs: 0,
    };
  } catch {
    return { hasEntry: false, value: null, updatedAtMs: 0 };
  }
}

export function loadSavedBoxSize(targetKey?: string | null): number | null {
  return loadLocalBoxPreferenceRecord(targetKey).value;
}

export function saveBoxSizePreference(targetKey: string, boxSize: number | null): void {
  if (typeof window === 'undefined') return;
  try {
    const key = `${BOX_SIZE_STORAGE_PREFIX}${targetKey}`;
    const cleanVal = boxSize && Number.isFinite(boxSize) && boxSize > 1 ? Math.floor(boxSize) : null;
    window.localStorage.setItem(
      key,
      JSON.stringify({ value: cleanVal, updatedAtMs: Date.now() })
    );
  } catch {
    // ignore storage quota/privacy failures
  }
}

/**
 * Computes remaining quantity, new received total, and status after receiving a full or partial delivery.
 */
export function applyRestockOrderReceipt(params: {
  orderedBaseQty: number;
  receivedBaseQtyBefore: number;
  newlyReceivedBaseQty: number;
  forceComplete?: boolean;
}): {
  receivedBaseQtyAfter: number;
  remainingBaseQty: number;
  status: RestockOrderStatus;
} {
  const ordered = Math.max(0, roundQty(params.orderedBaseQty));
  const before = Math.max(0, roundQty(params.receivedBaseQtyBefore));
  const added = Math.max(0, roundQty(params.newlyReceivedBaseQty));
  const receivedBaseQtyAfter = roundQty(before + added);
  const remainingBaseQty = Math.max(0, roundQty(ordered - receivedBaseQtyAfter));

  let status: RestockOrderStatus;
  if (params.forceComplete || remainingBaseQty <= 0.001) {
    status = 'COMPLETED';
  } else if (receivedBaseQtyAfter > 0) {
    status = 'PARTIAL';
  } else {
    status = 'PENDING';
  }

  return {
    receivedBaseQtyAfter,
    remainingBaseQty,
    status,
  };
}

export function getRestockOrderRemainingUnits(
  item: Pick<RestockOrderItem, 'orderedBaseQty' | 'receivedBaseQty' | 'orderMode' | 'boxSize'>
): { remainingBaseQty: number; remainingUnits: number } {
  const remainingBaseQty = Math.max(0, roundQty(item.orderedBaseQty - item.receivedBaseQty));
  const mult = item.orderMode === 'BOX' && item.boxSize > 1 ? item.boxSize : 1;
  const remainingUnits = roundQty(remainingBaseQty / mult);
  return { remainingBaseQty, remainingUnits };
}

const DEPT_STORAGE_PREFIX = 'psk_order_dept_v1:';
const KIRANAM_CATEGORIES = new Set([
  'rice-grains',
  'dal-pulses',
  'oils',
  'fresh-produce',
  'spices-masalas',
  'breakfast-items',
  'tea-coffee',
]);
const NON_KIRANAM_STRICT_CATEGORIES = new Set([
  'personal-care',
  'cleaning-products',
  'baby-products',
  'household',
]);
const POOJA_KEYWORD_REGEX =
  /\b(pooja|puja|agarbatti|camphor|karpooram|dhoop|kumkum|deepam|wick|samagri|sandalwood|chandan)\b/i;
const KIRANAM_KEYWORD_REGEX =
  /\b(atta|rava|sooji|suji|maida|besan|poha|atukulu|semiya|vermicelli|sugar|jaggery|bellam|salt|dal|pappu|rice|biyyam|oil|ghee|groundnut|groundnuts|palli|masala|mirchi|jeera|dhania|turmeric|pepper|tamarind|chintapandu)\b/i;

export interface CrossDeviceTargetPref {
  department?: StoreDepartment;
  departmentUpdatedAtMs?: number;
  orderMode?: RestockOrderMode;
  boxSize?: number;
  packUpdatedAtMs?: number;
}

function parseIsoMs(iso?: string): number {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

const BATCH_BOX_NOTE_REGEX = /\bbox(?:es)?\s*×\s*(\d+)\b/i;

/**
 * Derives per-product department and Box/Single preferences from Firestore restock orders and batches
 * so settings sync automatically across devices without extra collections.
 */
export function buildCrossDeviceTargetPrefs(
  restockOrderItems: RestockOrderItem[],
  batches: StockBatch[] = []
): Map<string, CrossDeviceTargetPref> {
  const map = new Map<string, CrossDeviceTargetPref>();

  const sortedOrders = [...restockOrderItems].sort(
    (a, b) =>
      Math.max(parseIsoMs(b.updatedAt), parseIsoMs(b.createdAt)) -
      Math.max(parseIsoMs(a.updatedAt), parseIsoMs(a.createdAt))
  );

  for (const item of sortedOrders) {
    const ts = Math.max(parseIsoMs(item.updatedAt), parseIsoMs(item.createdAt));
    const existing = map.get(item.targetKey) ?? {};

    if (
      !existing.department &&
      (item.department === 'KIRANAM' ||
        item.department === 'GENERAL' ||
        item.department === 'POOJA')
    ) {
      existing.department = item.department;
      existing.departmentUpdatedAtMs = ts;
    }

    if (existing.orderMode === undefined) {
      const isBox = item.orderMode === 'BOX' && item.boxSize > 1;
      existing.orderMode = isBox ? 'BOX' : 'SINGLE';
      existing.boxSize = isBox ? Math.round(item.boxSize) : 1;
      existing.packUpdatedAtMs = ts;
    }

    map.set(item.targetKey, existing);
  }

  const sortedBatches = [...batches].sort(
    (a, b) => parseIsoMs(b.createdAt) - parseIsoMs(a.createdAt)
  );

  for (const batch of sortedBatches) {
    const match = batch.notes ? BATCH_BOX_NOTE_REGEX.exec(batch.notes) : null;
    if (!match) continue;
    const parsedSize = parseInt(match[1], 10);
    if (!Number.isFinite(parsedSize) || parsedSize < 2) continue;

    const batchMs = parseIsoMs(batch.createdAt);
    const existing = map.get(batch.targetKey) ?? {};
    if (
      existing.packUpdatedAtMs === undefined ||
      batchMs > existing.packUpdatedAtMs
    ) {
      existing.orderMode = 'BOX';
      existing.boxSize = parsedSize;
      existing.packUpdatedAtMs = batchMs;
      map.set(batch.targetKey, existing);
    }
  }

  return map;
}

export function resolveEffectiveTargetPackMode(params: {
  targetKey?: string | null;
  trackingMode?: StockTrackingMode | null;
  crossDevicePref?: CrossDeviceTargetPref | null;
}): { orderMode: RestockOrderMode; boxSize: number } {
  if (params.trackingMode !== 'PACKAGED_VARIANT') {
    return { orderMode: 'SINGLE', boxSize: 12 };
  }

  const local = loadLocalBoxPreferenceRecord(params.targetKey);
  const remote = params.crossDevicePref;
  const hasRemote = Boolean(remote && remote.orderMode !== undefined);

  const fromLocal = (): { orderMode: RestockOrderMode; boxSize: number } =>
    local.value && local.value > 1
      ? { orderMode: 'BOX', boxSize: local.value }
      : { orderMode: 'SINGLE', boxSize: 12 };

  const fromRemote = (): { orderMode: RestockOrderMode; boxSize: number } =>
    remote?.orderMode === 'BOX' && remote.boxSize && remote.boxSize > 1
      ? { orderMode: 'BOX', boxSize: remote.boxSize }
      : { orderMode: 'SINGLE', boxSize: 12 };

  if (local.hasEntry && hasRemote) {
    return local.updatedAtMs >= (remote?.packUpdatedAtMs ?? 0)
      ? fromLocal()
      : fromRemote();
  }
  if (local.hasEntry) return fromLocal();
  if (hasRemote) return fromRemote();
  return { orderMode: 'SINGLE', boxSize: 12 };
}

interface LocalDeptPrefRecord {
  hasEntry: boolean;
  value: StoreDepartment | null;
  updatedAtMs: number;
}

function loadLocalDepartmentRecord(targetKey?: string | null): LocalDeptPrefRecord {
  if (!targetKey || typeof window === 'undefined') {
    return { hasEntry: false, value: null, updatedAtMs: 0 };
  }
  try {
    const raw = window.localStorage.getItem(`${DEPT_STORAGE_PREFIX}${targetKey}`);
    if (!raw) return { hasEntry: false, value: null, updatedAtMs: 0 };
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw) as { value?: unknown; updatedAtMs?: unknown };
      const val =
        parsed.value === 'KIRANAM' ||
        parsed.value === 'GENERAL' ||
        parsed.value === 'POOJA'
          ? parsed.value
          : null;
      const ts =
        typeof parsed.updatedAtMs === 'number' && Number.isFinite(parsed.updatedAtMs)
          ? parsed.updatedAtMs
          : 0;
      return { hasEntry: val !== null, value: val, updatedAtMs: ts };
    }
    if (raw === 'KIRANAM' || raw === 'GENERAL' || raw === 'POOJA') {
      return { hasEntry: true, value: raw, updatedAtMs: 0 };
    }
    return { hasEntry: false, value: null, updatedAtMs: 0 };
  } catch {
    return { hasEntry: false, value: null, updatedAtMs: 0 };
  }
}

export function loadSavedDepartment(targetKey?: string | null): StoreDepartment | null {
  return loadLocalDepartmentRecord(targetKey).value;
}

export function saveDepartmentPreference(targetKey: string, department: StoreDepartment): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${DEPT_STORAGE_PREFIX}${targetKey}`,
      JSON.stringify({ value: department, updatedAtMs: Date.now() })
    );
  } catch {
    // ignore storage quota/privacy failures
  }
}

export function resolveProductDepartment(params: {
  targetKey?: string | null;
  productName: string;
  category?: string;
  crossDevicePref?: CrossDeviceTargetPref | null;
}): StoreDepartment {
  const local = loadLocalDepartmentRecord(params.targetKey);
  const remote = params.crossDevicePref;
  const hasRemote = Boolean(remote && remote.department);

  if (local.hasEntry && local.value && hasRemote && remote?.department) {
    return local.updatedAtMs >= (remote.departmentUpdatedAtMs ?? 0)
      ? local.value
      : remote.department;
  }
  if (local.hasEntry && local.value) return local.value;
  if (hasRemote && remote?.department) return remote.department;

  const cat = (params.category || '').trim().toLowerCase();
  const name = params.productName || '';

  if (cat === 'pooja-religious' || POOJA_KEYWORD_REGEX.test(name)) {
    return 'POOJA';
  }
  if (KIRANAM_CATEGORIES.has(cat)) {
    return 'KIRANAM';
  }
  if (!NON_KIRANAM_STRICT_CATEGORIES.has(cat) && KIRANAM_KEYWORD_REGEX.test(name)) {
    return 'KIRANAM';
  }
  return 'GENERAL';
}

export function resolveRestockItemDepartment(
  item: Pick<RestockOrderItem, 'department' | 'targetKey' | 'productName'>,
  matchingTarget?: Pick<InventoryTargetInfo, 'category'> | null
): StoreDepartment {
  if (item.department === 'KIRANAM' || item.department === 'GENERAL' || item.department === 'POOJA') {
    return item.department;
  }
  return resolveProductDepartment({
    targetKey: item.targetKey,
    productName: item.productName,
    category: matchingTarget?.category,
  });
}

export function formatRestockOrderWhatsappText(
  items: RestockOrderItem[],
  targets?: Pick<InventoryTargetInfo, 'targetKey' | 'sellingPricePerUnit' | 'mrpPerUnit' | 'category'>[],
  departmentFilter: StoreDepartment | 'ALL' = 'ALL'
): string {
  const openItems = items.filter((i) => i.status === 'PENDING' || i.status === 'PARTIAL');
  if (openItems.length === 0) return 'No pending items on restock list.';

  const targetByKey = targets
    ? new Map(targets.map((t) => [t.targetKey, t]))
    : null;

  const formatDetail = (item: RestockOrderItem): string => {
    const { remainingBaseQty, remainingUnits } = getRestockOrderRemainingUnits(item);
    const matchingTarget = targetByKey?.get(item.targetKey);
    const resolvedMrp = item.mrp ?? matchingTarget?.mrpPerUnit ?? null;
    const resolvedSelling =
      item.sellingPrice ?? matchingTarget?.sellingPricePerUnit ?? null;
    const displayPrice =
      resolvedMrp !== null && resolvedMrp > 0 ? resolvedMrp : resolvedSelling;

    const pricePart =
      displayPrice !== null && displayPrice !== undefined && Number.isFinite(displayPrice)
        ? `MRP ₹${Number.isInteger(displayPrice) ? displayPrice : roundMoney(displayPrice)}${
            item.trackingMode === 'LOOSE_BULK' ? `/${item.unit}` : ''
          }`
        : null;

    const details: string[] = [];
    if (pricePart) details.push(pricePart);
    if (item.variantLabel) details.push(item.variantLabel);

    const qtyText =
      item.orderMode === 'BOX' && item.boxSize > 1
        ? `${remainingUnits} ${remainingUnits === 1 ? 'box' : 'boxes'} (${remainingBaseQty} ${item.unit})`
        : `${remainingBaseQty} ${item.unit}`;
    details.push(qtyText);

    const supplierSuffix = item.supplierName ? ` [${item.supplierName}]` : '';
    return `${details.join(' - ')}${supplierSuffix}`;
  };

  const formatGroupedItems = (deptItems: RestockOrderItem[]): string => {
    const groups: { key: string; productName: string; detailLines: string[] }[] = [];
    const indexByKey = new Map<string, number>();

    for (const item of deptItems) {
      const key = item.productName.trim().toLowerCase();
      const detail = formatDetail(item);
      const existingIdx = indexByKey.get(key);
      if (existingIdx !== undefined) {
        groups[existingIdx].detailLines.push(detail);
      } else {
        indexByKey.set(key, groups.length);
        groups.push({ key, productName: item.productName.trim(), detailLines: [detail] });
      }
    }

    return groups
      .map((grp, idx) => {
        if (grp.detailLines.length === 1) {
          return `${idx + 1}. ${grp.productName} - ${grp.detailLines[0]}`;
        }
        return `${idx + 1}. ${grp.productName}:\n${grp.detailLines
          .map((d) => `   • ${d}`)
          .join('\n')}`;
      })
      .join('\n');
  };

  if (departmentFilter !== 'ALL') {
    const deptItems = openItems.filter(
      (item) =>
        resolveRestockItemDepartment(item, targetByKey?.get(item.targetKey)) ===
        departmentFilter
    );
    const label =
      departmentFilter === 'KIRANAM'
        ? 'Kiranam'
        : departmentFilter === 'GENERAL'
        ? 'General'
        : 'Pooja';
    if (deptItems.length === 0) return `No pending ${label} items on restock list.`;
    return `${label} Restock Order List:\n${formatGroupedItems(deptItems)}`;
  }

  const sections: { key: StoreDepartment; title: string }[] = [
    { key: 'KIRANAM', title: '🌾 KIRANAM ORDER LIST' },
    { key: 'GENERAL', title: '🧴 GENERAL ORDER LIST' },
    { key: 'POOJA', title: '🪔 POOJA ORDER LIST' },
  ];

  const blocks = sections
    .map((sec) => {
      const deptItems = openItems.filter(
        (item) =>
          resolveRestockItemDepartment(item, targetByKey?.get(item.targetKey)) ===
          sec.key
      );
      if (deptItems.length === 0) return null;
      return `${sec.title}:\n${formatGroupedItems(deptItems)}`;
    })
    .filter((b): b is string => b !== null);

  return blocks.join('\n\n');
}
