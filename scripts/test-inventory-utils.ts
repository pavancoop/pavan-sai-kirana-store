import assert from 'node:assert/strict';
import {
  applyRestockOrderReceipt,
  buildCrossDeviceTargetPrefs,
  buildSalesReport,
  calculateBatchPreview,
  computeTargetLiveStock,
  computeVariantUnitMetrics,
  convertQtyToBulkUnit,
  formatRestockOrderWhatsappText,
  getInventoryTargetsFromGroups,
  getRestockOrderRemainingUnits,
  recomputeTargetBatchChain,
  resolveEffectiveTargetPackMode,
  resolveProductDepartment,
  resolveRestockBoxCalculation,
} from '../src/lib/inventoryUtils';
import { groupProductsByName } from '../src/lib/utils';
import { Order, Product, ProductCostSummary, RestockOrderItem, StockBatch } from '../src/types';

function makeProduct(overrides: Partial<Product>): Product {
  return {
    id: 'p1',
    name: 'Freedom Oil',
    brand: 'Freedom',
    category: 'Oils',
    subcategory: 'Sunflower',
    weight: '1',
    unit: 'L',
    sellingPrice: 140,
    mrp: 150,
    discount: 7,
    image: '',
    sellingMode: 'PACKAGED',
    stockStatus: 'in_stock',
    stockQuantity: 0,
    description: '',
    searchKeywords: [],
    isActive: true,
    slug: 'freedom-oil-1l',
    ...overrides,
  };
}

function makeOrder(overrides: Partial<Order>): Order {
  return {
    id: 'ord1',
    orderId: 'PSK-20261205-0001',
    orderNumber: 1,
    customerName: 'Test User',
    mobileNumber: '9999999999',
    address: 'Main Rd',
    pinCode: '500001',
    deliveryInstructions: '',
    items: [],
    subtotal: 0,
    deliveryCharge: 0,
    discount: 0,
    grandTotal: 0,
    paymentStatus: 'PENDING',
    orderStatus: 'NEW',
    whatsappStatus: 'NOT_STARTED',
    createdAt: '2026-12-05T11:00:00.000Z',
    updatedAt: '2026-12-05T11:00:00.000Z',
    ...overrides,
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  console.log(`PASS: ${name}`);
  passed++;
}

// 1. Same-day full offline sellout + restock price diff
test('1. Same-day restock after 5 packets sell out offline', () => {
  const res = calculateBatchPreview({
    entryType: 'RESTOCK',
    expectedBefore: 5,
    actualRemainingBefore: 0,
    quantityInput: 10,
    costPrice: 108,
    previousCostPrice: 100,
  });
  assert.equal(res.impliedOfflineSold, 5);
  assert.equal(res.stockAfter, 10);
  assert.equal(res.totalCost, 1080);
  assert.equal(res.costChangeAmount, 8);
  assert.equal(res.costChangePercent, 8);
});

// 2. Mixed online + offline sales before restock
test('2. Live expected stock subtracts online orders since last batch', () => {
  const oil = makeProduct({ id: 'oil_1l', name: 'Freedom Oil', weight: '1', unit: 'L', sellingPrice: 140 });
  const groups = groupProductsByName([oil]);
  const targets = getInventoryTargetsFromGroups(groups);
  const target = targets[0];
  const productsById = new Map([[oil.id, oil]]);

  const batch1: StockBatch = {
    id: 'b1',
    targetKey: target.targetKey,
    trackingMode: target.trackingMode,
    productId: oil.id,
    groupId: target.groupId,
    productName: oil.name,
    variantLabel: target.variantLabel,
    unit: 'pack',
    entryType: 'RESTOCK',
    quantityAdded: 5,
    costPrice: 120,
    totalCost: 600,
    previousCostPrice: null,
    costChangeAmount: null,
    costChangePercent: null,
    expectedBefore: 0,
    actualRemainingBefore: 0,
    impliedOfflineSold: 0,
    stockAfter: 5,
    createdAt: '2026-12-05T10:00:00.000Z',
  };

  const onlineOrder = makeOrder({
    createdAt: '2026-12-05T11:00:00.000Z',
    items: [
      {
        productId: oil.id,
        productName: oil.name,
        weight: '1',
        unit: 'L',
        quantity: 1,
        unitPrice: 140,
        mrp: 150,
        subtotal: 140,
      },
    ],
  });

  const cancelledOrder = makeOrder({
    id: 'ord_cancel',
    orderStatus: 'CANCELLED',
    createdAt: '2026-12-05T11:30:00.000Z',
    items: [
      {
        productId: oil.id,
        productName: oil.name,
        weight: '1',
        unit: 'L',
        quantity: 3,
        unitPrice: 140,
        mrp: 150,
        subtotal: 420,
      },
    ],
  });

  const live = computeTargetLiveStock(target, [batch1], [onlineOrder, cancelledOrder], productsById);
  assert.equal(live.isTracked, true);
  assert.equal(live.onlineSoldSinceLastBatch, 1);
  assert.equal(live.expectedOnShelf, 4);

  // Restock 10 @ 125 with 0 left -> 4 offline sold
  const next = calculateBatchPreview({
    entryType: 'RESTOCK',
    expectedBefore: live.expectedOnShelf,
    actualRemainingBefore: 0,
    quantityInput: 10,
    costPrice: 125,
    previousCostPrice: 120,
  });
  assert.equal(next.impliedOfflineSold, 4);
  assert.equal(next.stockAfter, 10);
});

// 3. Partial shelf remaining
test('3. Partial remaining stock on shelf calculates exact offline sales and total stock', () => {
  const res = calculateBatchPreview({
    entryType: 'RESTOCK',
    expectedBefore: 8,
    actualRemainingBefore: 3,
    quantityInput: 10,
    costPrice: 95,
    previousCostPrice: 100,
  });
  assert.equal(res.impliedOfflineSold, 5);
  assert.equal(res.stockAfter, 13);
  assert.equal(res.costChangeAmount, -5);
  assert.equal(res.costChangePercent, -5);
});

// 4. Online orders placed while tracked stock was 0 (allow orders at 0)
test('4. Negative expected stock from online orders does not produce negative offline sales', () => {
  const res = calculateBatchPreview({
    entryType: 'RESTOCK',
    expectedBefore: -2,
    actualRemainingBefore: 0,
    quantityInput: 10,
    costPrice: 100,
    previousCostPrice: null,
  });
  assert.equal(res.unloggedOnlineOrdersBefore, 2);
  assert.equal(res.impliedOfflineSold, 0);
  assert.equal(res.stockAfter, 10);
});

// 5. Loose bulk kg conversions and aggregation
test('5. Loose item converts 250g/500g/1kg online variants into bulk kg', () => {
  assert.equal(convertQtyToBulkUnit('250', 'g', 1, 'kg'), 0.25);
  assert.equal(convertQtyToBulkUnit('500', 'g', 2, 'kg'), 1);
  assert.equal(convertQtyToBulkUnit('500', 'ml', 3, 'L'), 1.5);

  const dal500 = makeProduct({
    id: 'dal_500',
    name: 'Toor Dal',
    weight: '500',
    unit: 'g',
    sellingPrice: 80,
    sellingMode: 'LOOSE',
  });
  const dal1kg = makeProduct({
    id: 'dal_1kg',
    name: 'Toor Dal',
    weight: '1',
    unit: 'kg',
    sellingPrice: 155,
    sellingMode: 'LOOSE',
  });
  const groups = groupProductsByName([dal500, dal1kg]);
  assert.equal(groups[0].sellingMode, 'LOOSE');
  const targets = getInventoryTargetsFromGroups(groups);
  assert.equal(targets.length, 1);
  assert.equal(targets[0].trackingMode, 'LOOSE_BULK');
  assert.equal(targets[0].unit, 'kg');
  assert.equal(targets[0].sellingPricePerUnit, 155);

  const productsById = new Map([
    [dal500.id, dal500],
    [dal1kg.id, dal1kg],
  ]);

  const batch1: StockBatch = {
    id: 'b_dal_1',
    targetKey: targets[0].targetKey,
    trackingMode: 'LOOSE_BULK',
    groupId: targets[0].groupId,
    productName: 'Toor Dal',
    variantLabel: 'Bulk (kg)',
    unit: 'kg',
    entryType: 'RESTOCK',
    quantityAdded: 10,
    costPrice: 130,
    totalCost: 1300,
    previousCostPrice: null,
    costChangeAmount: null,
    costChangePercent: null,
    expectedBefore: 0,
    actualRemainingBefore: 0,
    impliedOfflineSold: 0,
    stockAfter: 10,
    createdAt: '2026-12-05T09:00:00.000Z',
  };

  const ord = makeOrder({
    createdAt: '2026-12-05T10:30:00.000Z',
    items: [
      { productId: dal500.id, productName: 'Toor Dal', weight: '500', unit: 'g', quantity: 2, unitPrice: 80, mrp: 90, subtotal: 160 },
      { productId: dal1kg.id, productName: 'Toor Dal', weight: '1', unit: 'kg', quantity: 1, unitPrice: 155, mrp: 170, subtotal: 155 },
    ],
  });

  const live = computeTargetLiveStock(targets[0], [batch1], [ord], productsById);
  assert.equal(live.onlineSoldSinceLastBatch, 2); // 1kg + 1kg
  assert.equal(live.expectedOnShelf, 8);
});

// 6. Damage vs Offline Sale vs Shelf Count
test('6. Damage does not count as offline sale; Shelf Count updates stock and logs offline sale', () => {
  const dmg = calculateBatchPreview({
    entryType: 'DAMAGE',
    expectedBefore: 10,
    actualRemainingBefore: 0,
    quantityInput: 2,
    costPrice: null,
    previousCostPrice: 100,
  });
  assert.equal(dmg.impliedOfflineSold, 0);
  assert.equal(dmg.stockAfter, 8);
  assert.equal(dmg.quantityAdded, -2);

  const count = calculateBatchPreview({
    entryType: 'SHELF_COUNT',
    expectedBefore: 8,
    actualRemainingBefore: 3,
    quantityInput: 0,
    costPrice: null,
    previousCostPrice: 100,
  });
  assert.equal(count.impliedOfflineSold, 5);
  assert.equal(count.stockAfter, 3);
  assert.equal(count.quantityAdded, 0);
});

// 7. Monthly Sales Report aggregation
test('7. Monthly report merges purchases, online sales, offline sales, and gross profit', () => {
  const oil = makeProduct({ id: 'oil_1l', name: 'Freedom Oil', weight: '1', unit: 'L', sellingPrice: 150 });
  const groups = groupProductsByName([oil]);
  const targets = getInventoryTargetsFromGroups(groups);
  const productsById = new Map([[oil.id, oil]]);

  const batches: StockBatch[] = [
    {
      id: 'b1',
      targetKey: 'variant:oil_1l',
      trackingMode: 'PACKAGED_VARIANT',
      productId: 'oil_1l',
      groupId: 'freedom-oil',
      productName: 'Freedom Oil',
      variantLabel: '1 L',
      unit: 'pack',
      entryType: 'RESTOCK',
      quantityAdded: 5,
      costPrice: 100,
      totalCost: 500,
      previousCostPrice: null,
      costChangeAmount: null,
      costChangePercent: null,
      expectedBefore: 0,
      actualRemainingBefore: 0,
      impliedOfflineSold: 0,
      stockAfter: 5,
      createdAt: '2026-12-05T09:00:00.000Z',
    },
    {
      id: 'b2',
      targetKey: 'variant:oil_1l',
      trackingMode: 'PACKAGED_VARIANT',
      productId: 'oil_1l',
      groupId: 'freedom-oil',
      productName: 'Freedom Oil',
      variantLabel: '1 L',
      unit: 'pack',
      entryType: 'RESTOCK',
      quantityAdded: 5,
      costPrice: 120,
      totalCost: 600,
      previousCostPrice: 100,
      costChangeAmount: 20,
      costChangePercent: 20,
      expectedBefore: 4,
      actualRemainingBefore: 0,
      impliedOfflineSold: 4,
      stockAfter: 5,
      createdAt: '2026-12-05T15:00:00.000Z',
    },
  ];

  const orders: Order[] = [
    makeOrder({
      createdAt: '2026-12-05T11:00:00.000Z',
      items: [{ productId: 'oil_1l', productName: 'Freedom Oil', weight: '1', unit: 'L', quantity: 1, unitPrice: 150, mrp: 160, subtotal: 150 }],
    }),
  ];

  const summaries = new Map<string, ProductCostSummary>();
  summaries.set('variant:oil_1l', {
    targetKey: 'variant:oil_1l',
    trackingMode: 'PACKAGED_VARIANT',
    productId: 'oil_1l',
    groupId: 'freedom-oil',
    productName: 'Freedom Oil',
    variantLabel: '1 L',
    unit: 'pack',
    latestCostPrice: 120,
    previousCostPrice: 100,
    costChangeAmount: 20,
    costChangePercent: 20,
    lastRestockedAt: '2026-12-05T15:00:00.000Z',
    lastBatchId: 'b2',
    updatedAt: '2026-12-05T15:00:00.000Z',
  });

  const rows = buildSalesReport({
    startMs: new Date('2026-12-01T00:00:00.000Z').getTime(),
    endMs: new Date('2026-12-31T23:59:59.999Z').getTime(),
    targets,
    batches,
    orders,
    productsById,
    costSummaries: summaries,
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].purchasedQty, 10);
  assert.equal(rows[0].purchasedSpend, 1100);
  assert.equal(rows[0].avgCostPrice, 110);
  assert.equal(rows[0].onlineSoldQty, 1);
  assert.equal(rows[0].offlineSoldQty, 4);
  assert.equal(rows[0].totalSoldQty, 5);
  assert.equal(rows[0].estTotalRevenue, 750); // 150 + 4 * 150
  assert.equal(rows[0].estGrossProfit, 200); // 750 - (5 * 110)
});

// 8. Recompute chain after editing or deleting a batch
test('8. Editing Sugar cost from 280/kg to 56/kg recomputes totalCost and subsequent diff chain', () => {
  const sugar = makeProduct({
    id: 'sugar_1kg',
    name: 'Sugar',
    weight: '1',
    unit: 'kg',
    sellingPrice: 60,
    sellingMode: 'LOOSE',
  });
  const productsById = new Map([[sugar.id, sugar]]);

  const b1: StockBatch = {
    id: 'sb1',
    targetKey: 'loose:sugar',
    trackingMode: 'LOOSE_BULK',
    groupId: 'sugar',
    productName: 'Sugar',
    variantLabel: 'Bulk (kg)',
    unit: 'kg',
    entryType: 'RESTOCK',
    quantityAdded: 5,
    costPrice: 56, // corrected from 280
    totalCost: 1400, // stale before recompute
    previousCostPrice: null,
    costChangeAmount: null,
    costChangePercent: null,
    expectedBefore: 0,
    actualRemainingBefore: 0,
    impliedOfflineSold: 0,
    stockAfter: 5,
    createdAt: '2026-12-05T10:00:00.000Z',
  };

  const b2: StockBatch = {
    id: 'sb2',
    targetKey: 'loose:sugar',
    trackingMode: 'LOOSE_BULK',
    groupId: 'sugar',
    productName: 'Sugar',
    variantLabel: 'Bulk (kg)',
    unit: 'kg',
    entryType: 'RESTOCK',
    quantityAdded: 5,
    costPrice: 60,
    totalCost: 300,
    previousCostPrice: 280, // stale before recompute
    costChangeAmount: -220, // stale before recompute
    costChangePercent: -78.57,
    expectedBefore: 5,
    actualRemainingBefore: 1,
    impliedOfflineSold: 4,
    stockAfter: 6,
    createdAt: '2026-12-05T14:00:00.000Z',
  };

  const ord = makeOrder({
    createdAt: '2026-12-05T12:00:00.000Z',
    items: [
      { productId: 'sugar_1kg', productName: 'Sugar', weight: '1', unit: 'kg', quantity: 1, unitPrice: 60, mrp: 65, subtotal: 60 },
    ],
  });

  const chain = recomputeTargetBatchChain([b1, b2], [ord], productsById);
  assert.equal(chain.updatedBatches.length, 2);
  assert.equal(chain.updatedBatches[0].totalCost, 280);
  assert.equal(chain.updatedBatches[1].previousCostPrice, 56);
  assert.equal(chain.updatedBatches[1].costChangeAmount, 4);
  assert.equal(chain.updatedBatches[1].expectedBefore, 4); // 5 - 1 online
  assert.equal(chain.updatedBatches[1].impliedOfflineSold, 3); // 4 - 1 remaining
  assert.equal(chain.latestCostBatch?.id, 'sb2');
  assert.equal(chain.latestStockAfter, 6);
});

test('9. Variant unit rates & Best Value pill compute accurately across pack weights', () => {
  const oilVariants = [
    makeProduct({ id: 'o1', weight: '500', unit: 'g', sellingPrice: 70 }),
    makeProduct({ id: 'o2', weight: '1', unit: 'kg', sellingPrice: 127 }),
    makeProduct({ id: 'o3', weight: '5', unit: 'kg', sellingPrice: 873 }),
    makeProduct({ id: 'o4', weight: '25', unit: 'kg', sellingPrice: 2970 }),
  ];
  const metrics = computeVariantUnitMetrics(oilVariants);
  assert.equal(metrics.get('o1')?.unitRateLabel, '₹140/kg');
  assert.equal(metrics.get('o2')?.unitRateLabel, '₹127/kg');
  assert.equal(metrics.get('o3')?.unitRateLabel, '₹174.6/kg');
  assert.equal(metrics.get('o4')?.unitRateLabel, '₹118.8/kg');
  assert.equal(metrics.get('o4')?.isBestValue, true);
  assert.equal(metrics.get('o2')?.isBestValue, false);

  const spiceVariants = [
    makeProduct({ id: 's1', weight: '50', unit: 'g', sellingPrice: 12 }),
    makeProduct({ id: 's2', weight: '100', unit: 'g', sellingPrice: 20 }),
  ];
  const spiceMetrics = computeVariantUnitMetrics(spiceVariants);
  assert.equal(spiceMetrics.get('s1')?.unitRateLabel, '₹24/100g');
  assert.equal(spiceMetrics.get('s2')?.unitRateLabel, '₹20/100g');
  assert.equal(spiceMetrics.get('s2')?.isBestValue, true);
});

test('10. Box / Sheet restock multiplier converts boxes and box/total cost accurately', () => {
  // 2 boxes of 12 Marie Gold packets @ ₹108 per box = 24 packs @ ₹9.00/pack
  const boxCalc = resolveRestockBoxCalculation({
    quantityInput: 2,
    boxMultiplier: 12,
    costMode: 'BOX',
    costInput: 108,
  });
  assert.equal(boxCalc.effectiveQuantity, 24);
  assert.equal(boxCalc.effectiveUnitCost, 9);

  // 2 sheets of 12 Ariel sachets for ₹204 total = 24 packs @ ₹8.50/pack
  const totalCalc = resolveRestockBoxCalculation({
    quantityInput: 2,
    boxMultiplier: 12,
    costMode: 'TOTAL',
    costInput: 204,
  });
  assert.equal(totalCalc.effectiveQuantity, 24);
  assert.equal(totalCalc.effectiveUnitCost, 8.5);

  // 2 Lux Mega Packs (×3) with per-pack cost ₹34 = 6 soaps @ ₹34/pack
  const unitCalc = resolveRestockBoxCalculation({
    quantityInput: 2,
    boxMultiplier: 3,
    costMode: 'UNIT',
    costInput: 34,
  });
  assert.equal(unitCalc.effectiveQuantity, 6);
  assert.equal(unitCalc.effectiveUnitCost, 34);
});

test('11. Restock Order receipt math handles full, partial, and force-completed deliveries', () => {
  // Ordered 2 boxes (24 packs), supplier brings 1 box (12 packs)
  const partial1 = applyRestockOrderReceipt({
    orderedBaseQty: 24,
    receivedBaseQtyBefore: 0,
    newlyReceivedBaseQty: 12,
  });
  assert.equal(partial1.receivedBaseQtyAfter, 12);
  assert.equal(partial1.remainingBaseQty, 12);
  assert.equal(partial1.status, 'PARTIAL');

  // Remaining 1 box delivered next -> COMPLETED
  const partial2 = applyRestockOrderReceipt({
    orderedBaseQty: 24,
    receivedBaseQtyBefore: partial1.receivedBaseQtyAfter,
    newlyReceivedBaseQty: 12,
  });
  assert.equal(partial2.receivedBaseQtyAfter, 24);
  assert.equal(partial2.remainingBaseQty, 0);
  assert.equal(partial2.status, 'COMPLETED');

  // Ordered 24, delivered 18, marked completed anyway
  const forced = applyRestockOrderReceipt({
    orderedBaseQty: 24,
    receivedBaseQtyBefore: 0,
    newlyReceivedBaseQty: 18,
    forceComplete: true,
  });
  assert.equal(forced.receivedBaseQtyAfter, 18);
  assert.equal(forced.remainingBaseQty, 6);
  assert.equal(forced.status, 'COMPLETED');

  const rem = getRestockOrderRemainingUnits({
    orderedBaseQty: 24,
    receivedBaseQty: 12,
    orderMode: 'BOX',
    boxSize: 12,
  });
  assert.equal(rem.remainingBaseQty, 12);
  assert.equal(rem.remainingUnits, 1);
});

test('12. WhatsApp checklist formatter skips completed items and shows remaining boxes/units', () => {
  const sampleItems: RestockOrderItem[] = [
    {
      id: 'r1',
      targetKey: 'p_gg',
      productId: 'p_gg',
      groupId: 'grp_gg',
      productName: 'Good Day Biscuits',
      variantLabel: '50 g',
      trackingMode: 'PACKAGED_VARIANT',
      unit: 'pack',
      department: 'GENERAL',
      mrp: 5,
      sellingPrice: 5,
      orderMode: 'BOX',
      boxSize: 12,
      orderedUnits: 2,
      orderedBaseQty: 24,
      receivedBaseQty: 12,
      totalPaidAmount: 108,
      status: 'PARTIAL',
      supplierName: 'Ramesh Traders',
      createdAt: '2026-12-08T10:00:00.000Z',
      updatedAt: '2026-12-08T11:00:00.000Z',
    },
    {
      id: 'r2',
      targetKey: 'loose_sugar',
      groupId: 'grp_sugar',
      productName: 'Sugar',
      variantLabel: 'Loose Bulk (kg)',
      trackingMode: 'LOOSE_BULK',
      unit: 'kg',
      department: 'KIRANAM',
      orderMode: 'SINGLE',
      boxSize: 1,
      orderedUnits: 5,
      orderedBaseQty: 5,
      receivedBaseQty: 0,
      totalPaidAmount: 0,
      status: 'PENDING',
      createdAt: '2026-12-08T10:05:00.000Z',
      updatedAt: '2026-12-08T10:05:00.000Z',
    },
    {
      id: 'r_pooja',
      targetKey: 'p_camphor',
      groupId: 'grp_camphor',
      productName: 'Cycle Pure Camphor',
      variantLabel: '50 g',
      trackingMode: 'PACKAGED_VARIANT',
      unit: 'pack',
      department: 'POOJA',
      mrp: 50,
      sellingPrice: 50,
      orderMode: 'SINGLE',
      boxSize: 1,
      orderedUnits: 3,
      orderedBaseQty: 3,
      receivedBaseQty: 0,
      totalPaidAmount: 0,
      status: 'PENDING',
      createdAt: '2026-12-08T10:06:00.000Z',
      updatedAt: '2026-12-08T10:06:00.000Z',
    },
    {
      id: 'r3',
      targetKey: 'p_done',
      groupId: 'grp_salt',
      productName: 'Salt',
      variantLabel: '1 kg',
      trackingMode: 'PACKAGED_VARIANT',
      unit: 'pack',
      department: 'KIRANAM',
      orderMode: 'SINGLE',
      boxSize: 1,
      orderedUnits: 10,
      orderedBaseQty: 10,
      receivedBaseQty: 10,
      totalPaidAmount: 200,
      status: 'COMPLETED',
      createdAt: '2026-12-08T09:00:00.000Z',
      updatedAt: '2026-12-08T10:00:00.000Z',
    },
  ];

  const groupedText = formatRestockOrderWhatsappText(
    sampleItems,
    [{ targetKey: 'loose_sugar', sellingPricePerUnit: 46, mrpPerUnit: 52 }],
    'ALL'
  );
  assert.equal(groupedText.includes('Salt'), false);
  assert.equal(groupedText.includes('KIRANAM ORDER LIST'), true);
  assert.equal(groupedText.includes('GENERAL ORDER LIST'), true);
  assert.equal(groupedText.includes('POOJA ORDER LIST'), true);
  assert.equal(groupedText.includes('1. Sugar - MRP ₹52/kg - Loose Bulk (kg) - 5 kg'), true);
  assert.equal(groupedText.includes('1. Good Day Biscuits - MRP ₹5 - 50 g - 1 box (12 pack) [Ramesh Traders]'), true);
  assert.equal(groupedText.includes('1. Cycle Pure Camphor - MRP ₹50 - 50 g - 3 pack'), true);

  const kiranamOnly = formatRestockOrderWhatsappText(
    sampleItems,
    [{ targetKey: 'loose_sugar', sellingPricePerUnit: 46, mrpPerUnit: 52 }],
    'KIRANAM'
  );
  assert.equal(kiranamOnly.includes('Good Day'), false);
  assert.equal(kiranamOnly.includes('Camphor'), false);
  assert.equal(kiranamOnly.includes('Kiranam Restock Order List:'), true);
  assert.equal(kiranamOnly.includes('1. Sugar - MRP ₹52/kg - Loose Bulk (kg) - 5 kg'), true);

  // Multi-variant grouping (Option A bullet sub-lines)
  const medimixVariants: RestockOrderItem[] = [
    {
      ...sampleItems[0],
      id: 'm1',
      targetKey: 'v_m125',
      productName: 'Medimix Classic Ayurvedic Soap',
      variantLabel: '125 g',
      mrp: 52,
      orderMode: 'SINGLE',
      boxSize: 1,
      orderedUnits: 3,
      orderedBaseQty: 3,
      receivedBaseQty: 0,
      supplierName: undefined,
    },
    {
      ...sampleItems[0],
      id: 'm2',
      targetKey: 'v_m75',
      productName: 'Medimix Classic Ayurvedic Soap',
      variantLabel: '75 g',
      mrp: 37,
      orderMode: 'SINGLE',
      boxSize: 1,
      orderedUnits: 3,
      orderedBaseQty: 3,
      receivedBaseQty: 0,
      supplierName: undefined,
    },
    sampleItems[0],
  ];
  const groupedVariantsText = formatRestockOrderWhatsappText(medimixVariants, undefined, 'GENERAL');
  assert.equal(
    groupedVariantsText.includes(
      '1. Medimix Classic Ayurvedic Soap:\n   • MRP ₹52 - 125 g - 3 pack\n   • MRP ₹37 - 75 g - 3 pack'
    ),
    true
  );
  assert.equal(
    groupedVariantsText.includes('2. Good Day Biscuits - MRP ₹5 - 50 g - 1 box (12 pack) [Ramesh Traders]'),
    true
  );
});

test('13. Smart department resolver separates Kiranam staples, Pooja items, and General FMCG', () => {
  assert.equal(
    resolveProductDepartment({ productName: 'Bombay Rava', category: 'packaged-foods' }),
    'KIRANAM'
  );
  assert.equal(
    resolveProductDepartment({ productName: 'Aashirvaad Shudh Chakki Atta', category: 'packaged-foods' }),
    'KIRANAM'
  );
  assert.equal(
    resolveProductDepartment({ productName: 'Sunflower Oil', category: 'oils' }),
    'KIRANAM'
  );
  assert.equal(
    resolveProductDepartment({ productName: 'Cycle Pure Camphor', category: 'packaged-foods' }),
    'POOJA'
  );
  assert.equal(
    resolveProductDepartment({ productName: 'Mangaldeep Agarbatti', category: 'pooja-religious' }),
    'POOJA'
  );
  // Hair Oil in personal-care must stay GENERAL (not confused with cooking oil)
  assert.equal(
    resolveProductDepartment({ productName: 'Parachute Coconut Hair Oil', category: 'personal-care' }),
    'GENERAL'
  );
  assert.equal(
    resolveProductDepartment({ productName: 'Medimix Classic Ayurvedic Soap', category: 'personal-care' }),
    'GENERAL'
  );
});

test('14. Cross-device Firestore memory derives latest department and Box/Single mode', () => {
  const historyOrders: RestockOrderItem[] = [
    {
      id: 'old_gg',
      targetKey: 'variant:gg',
      groupId: 'grp_gg',
      productName: 'Good Day Biscuits',
      variantLabel: '35 g',
      trackingMode: 'PACKAGED_VARIANT',
      unit: 'pack',
      department: 'GENERAL',
      orderMode: 'SINGLE',
      boxSize: 1,
      orderedUnits: 5,
      orderedBaseQty: 5,
      receivedBaseQty: 5,
      totalPaidAmount: 22,
      status: 'COMPLETED',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 'new_gg',
      targetKey: 'variant:gg',
      groupId: 'grp_gg',
      productName: 'Good Day Biscuits',
      variantLabel: '35 g',
      trackingMode: 'PACKAGED_VARIANT',
      unit: 'pack',
      department: 'KIRANAM', // overridden by user later
      orderMode: 'BOX',
      boxSize: 12,
      orderedUnits: 2,
      orderedBaseQty: 24,
      receivedBaseQty: 24,
      totalPaidAmount: 108,
      status: 'COMPLETED',
      createdAt: '2026-12-05T10:00:00.000Z',
      updatedAt: '2026-12-06T10:00:00.000Z',
    },
  ];

  const batchWithBoxNote: StockBatch = {
    id: 'b_ariel',
    targetKey: 'variant:ariel',
    trackingMode: 'PACKAGED_VARIANT',
    productId: 'ariel',
    groupId: 'grp_ariel',
    productName: 'Ariel Sachet',
    variantLabel: '65 g',
    unit: 'pack',
    entryType: 'RESTOCK',
    quantityAdded: 24,
    costPrice: 8.5,
    totalCost: 204,
    previousCostPrice: null,
    costChangeAmount: null,
    costChangePercent: null,
    expectedBefore: 0,
    actualRemainingBefore: 0,
    impliedOfflineSold: 0,
    stockAfter: 24,
    notes: '2 boxes × 12',
    createdAt: '2026-12-07T09:00:00.000Z',
  };

  const prefs = buildCrossDeviceTargetPrefs(historyOrders, [batchWithBoxNote]);

  // Newer Firestore order wins (no localStorage needed on new device)
  const ggPack = resolveEffectiveTargetPackMode({
    targetKey: 'variant:gg',
    trackingMode: 'PACKAGED_VARIANT',
    crossDevicePref: prefs.get('variant:gg'),
  });
  assert.equal(ggPack.orderMode, 'BOX');
  assert.equal(ggPack.boxSize, 12);

  const ggDept = resolveProductDepartment({
    targetKey: 'variant:gg',
    productName: 'Good Day Biscuits',
    category: 'biscuits-snacks',
    crossDevicePref: prefs.get('variant:gg'),
  });
  assert.equal(ggDept, 'KIRANAM');

  // Batch note fallback also syncs box size across devices
  const arielPack = resolveEffectiveTargetPackMode({
    targetKey: 'variant:ariel',
    trackingMode: 'PACKAGED_VARIANT',
    crossDevicePref: prefs.get('variant:ariel'),
  });
  assert.equal(arielPack.orderMode, 'BOX');
  assert.equal(arielPack.boxSize, 12);
});

console.log(`\nALL ${passed} INVENTORY TESTS PASSED`);
