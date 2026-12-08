import { auth, db, isFirebaseConfigured } from './firebase';
import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Order,
  Product,
  ProductCostSummary,
  StockBatch,
  StockEntryType,
} from '@/types';
import {
  calculateBatchPreview,
  InventoryTargetInfo,
  recomputeTargetBatchChain,
} from './inventoryUtils';

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function toSafeSummaryDocId(targetKey: string): string {
  return targetKey.replace(/\//g, '_');
}

export async function getStockBatches(): Promise<StockBatch[]> {
  if (!isFirebaseConfigured() || !db) return [];

  const batchesRef = collection(db, 'stock_batches');
  const q = query(batchesRef, orderBy('createdAt', 'desc'));
  const snap = await getDocs(q);

  return snap.docs.map((docSnap) => {
    const data = docSnap.data();
    return {
      ...data,
      id: docSnap.id,
      createdAt: toIsoString(data.createdAt),
    } as StockBatch;
  });
}

export async function getProductCostSummaries(): Promise<Map<string, ProductCostSummary>> {
  const map = new Map<string, ProductCostSummary>();
  if (!isFirebaseConfigured() || !db) return map;

  const summariesRef = collection(db, 'product_cost_summary');
  const snap = await getDocs(summariesRef);

  snap.docs.forEach((docSnap) => {
    const data = docSnap.data();
    const summary: ProductCostSummary = {
      ...(data as Omit<ProductCostSummary, 'lastRestockedAt' | 'updatedAt'>),
      targetKey: data.targetKey || docSnap.id,
      lastRestockedAt: toIsoString(data.lastRestockedAt),
      updatedAt: toIsoString(data.updatedAt),
    };
    map.set(summary.targetKey, summary);
  });

  return map;
}

export interface RecordStockEntryInput {
  target: InventoryTargetInfo;
  entryType: StockEntryType;
  expectedBefore: number;
  actualRemainingBefore: number;
  quantityInput: number;
  costPrice: number | null;
  supplierName?: string;
  notes?: string;
}

export async function recordStockEntry(input: RecordStockEntryInput): Promise<{ batchId: string; stockAfter: number }> {
  if (!isFirebaseConfigured() || !db) {
    throw new Error('Firebase is not configured.');
  }

  const currentUserEmail = auth?.currentUser?.email || auth?.currentUser?.uid || 'admin';
  const firestore = db;

  return await runTransaction(firestore, async (tx) => {
    const summaryRef = doc(firestore, 'product_cost_summary', toSafeSummaryDocId(input.target.targetKey));
    const summarySnap = await tx.get(summaryRef);

    const productRef =
      input.target.trackingMode === 'PACKAGED_VARIANT' && input.target.productId
        ? doc(firestore, 'products', input.target.productId)
        : null;
    const productSnap = productRef ? await tx.get(productRef) : null;

    const existingSummary = summarySnap.exists() ? (summarySnap.data() as Partial<ProductCostSummary>) : null;
    const previousCostPrice =
      existingSummary?.latestCostPrice !== undefined && existingSummary.latestCostPrice !== null
        ? existingSummary.latestCostPrice
        : null;

    const calc = calculateBatchPreview({
      entryType: input.entryType,
      expectedBefore: input.expectedBefore,
      actualRemainingBefore: input.actualRemainingBefore,
      quantityInput: input.quantityInput,
      costPrice: input.costPrice,
      previousCostPrice,
    });

    const batchRef = doc(collection(firestore, 'stock_batches'));
    const batchDoc: Record<string, unknown> = {
      id: batchRef.id,
      targetKey: input.target.targetKey,
      trackingMode: input.target.trackingMode,
      groupId: input.target.groupId,
      productName: input.target.productName,
      variantLabel: input.target.variantLabel,
      unit: input.target.unit,
      entryType: input.entryType,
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
      createdBy: currentUserEmail,
      createdAt: serverTimestamp(),
    };

    if (input.target.productId) {
      batchDoc.productId = input.target.productId;
    }
    if (input.supplierName && input.supplierName.trim()) {
      batchDoc.supplierName = input.supplierName.trim();
    }
    if (input.notes && input.notes.trim()) {
      batchDoc.notes = input.notes.trim();
    }

    tx.set(batchRef, batchDoc);

    if (calc.costPrice !== null) {
      const summaryDoc: Record<string, unknown> = {
        targetKey: input.target.targetKey,
        trackingMode: input.target.trackingMode,
        groupId: input.target.groupId,
        productName: input.target.productName,
        variantLabel: input.target.variantLabel,
        unit: input.target.unit,
        latestCostPrice: calc.costPrice,
        previousCostPrice: calc.previousCostPrice,
        costChangeAmount: calc.costChangeAmount,
        costChangePercent: calc.costChangePercent,
        lastRestockedAt: serverTimestamp(),
        lastBatchId: batchRef.id,
        updatedAt: serverTimestamp(),
      };
      if (input.target.productId) {
        summaryDoc.productId = input.target.productId;
      }
      tx.set(summaryRef, summaryDoc, { merge: true });
    }

    // Update stockQuantity on packaged product without modifying stockStatus (keeps allowing orders at 0)
    if (productRef && productSnap?.exists()) {
      tx.update(productRef, {
        stockQuantity: calc.stockAfter,
        updatedAt: serverTimestamp(),
      });
    }

    return {
      batchId: batchRef.id,
      stockAfter: calc.stockAfter,
    };
  });
}

async function commitRecomputedChain(
  targetMeta: {
    targetKey: string;
    trackingMode: StockBatch['trackingMode'];
    productId?: string;
    groupId: string;
    productName: string;
    variantLabel: string;
    unit: string;
  },
  remainingBatches: StockBatch[],
  deletedBatchId: string | null,
  editedBatchMeta: { id: string; supplierName?: string; notes?: string } | null,
  orders: Order[],
  productsById: Map<string, Product>
): Promise<void> {
  if (!isFirebaseConfigured() || !db) {
    throw new Error('Firebase is not configured.');
  }

  const firestore = db;
  const { updatedBatches, latestCostBatch, latestStockAfter } = recomputeTargetBatchChain(
    remainingBatches,
    orders,
    productsById
  );

  const wb = writeBatch(firestore);

  if (deletedBatchId) {
    wb.delete(doc(firestore, 'stock_batches', deletedBatchId));
  }

  for (const b of updatedBatches) {
    const bRef = doc(firestore, 'stock_batches', b.id);
    const updatePayload: Record<string, unknown> = {
      quantityAdded: b.quantityAdded,
      costPrice: b.costPrice,
      totalCost: b.totalCost,
      previousCostPrice: b.previousCostPrice,
      costChangeAmount: b.costChangeAmount,
      costChangePercent: b.costChangePercent,
      expectedBefore: b.expectedBefore,
      actualRemainingBefore: b.actualRemainingBefore,
      impliedOfflineSold: b.impliedOfflineSold,
      stockAfter: b.stockAfter,
      unloggedOnlineOrdersBefore: b.unloggedOnlineOrdersBefore ?? 0,
    };

    if (editedBatchMeta && editedBatchMeta.id === b.id) {
      updatePayload.supplierName = editedBatchMeta.supplierName?.trim()
        ? editedBatchMeta.supplierName.trim()
        : deleteField();
      updatePayload.notes = editedBatchMeta.notes?.trim()
        ? editedBatchMeta.notes.trim()
        : deleteField();
    }

    wb.update(bRef, updatePayload);
  }

  const summaryRef = doc(firestore, 'product_cost_summary', toSafeSummaryDocId(targetMeta.targetKey));
  if (latestCostBatch && latestCostBatch.costPrice !== null) {
    const summaryDoc: Record<string, unknown> = {
      targetKey: targetMeta.targetKey,
      trackingMode: targetMeta.trackingMode,
      groupId: targetMeta.groupId,
      productName: targetMeta.productName,
      variantLabel: targetMeta.variantLabel,
      unit: targetMeta.unit,
      latestCostPrice: latestCostBatch.costPrice,
      previousCostPrice: latestCostBatch.previousCostPrice,
      costChangeAmount: latestCostBatch.costChangeAmount,
      costChangePercent: latestCostBatch.costChangePercent,
      lastRestockedAt: Timestamp.fromDate(new Date(latestCostBatch.createdAt)),
      lastBatchId: latestCostBatch.id,
      updatedAt: serverTimestamp(),
    };
    if (targetMeta.productId) {
      summaryDoc.productId = targetMeta.productId;
    }
    wb.set(summaryRef, summaryDoc, { merge: true });
  } else {
    wb.delete(summaryRef);
  }

  if (targetMeta.trackingMode === 'PACKAGED_VARIANT' && targetMeta.productId) {
    const productRef = doc(firestore, 'products', targetMeta.productId);
    const productSnap = await getDoc(productRef);
    if (productSnap.exists()) {
      wb.update(productRef, {
        stockQuantity: latestStockAfter,
        updatedAt: serverTimestamp(),
      });
    }
  }

  await wb.commit();
}

export interface UpdateStockBatchInput {
  batch: StockBatch;
  quantityInput: number;
  costPrice: number | null;
  actualRemainingBefore: number;
  supplierName?: string;
  notes?: string;
  orders: Order[];
  productsById: Map<string, Product>;
}

export async function updateStockBatch(input: UpdateStockBatchInput): Promise<void> {
  if (!isFirebaseConfigured() || !db) {
    throw new Error('Firebase is not configured.');
  }

  const snap = await getDocs(
    query(collection(db, 'stock_batches'), where('targetKey', '==', input.batch.targetKey))
  );

  const batchesForTarget: StockBatch[] = snap.docs.map((docSnap) => {
    const data = docSnap.data();
    return {
      ...data,
      id: docSnap.id,
      createdAt: toIsoString(data.createdAt),
    } as StockBatch;
  });

  const targetExists = batchesForTarget.some((b) => b.id === input.batch.id);
  if (!targetExists) {
    throw new Error('Batch not found. Please refresh and try again.');
  }

  const modifiedList = batchesForTarget.map((b) => {
    if (b.id !== input.batch.id) return b;
    const isOutflow = b.entryType === 'OFFLINE_SALE' || b.entryType === 'DAMAGE';
    const nextQty =
      b.entryType === 'SHELF_COUNT'
        ? 0
        : isOutflow
        ? -Math.abs(input.quantityInput)
        : Math.abs(input.quantityInput);

    return {
      ...b,
      quantityAdded: nextQty,
      costPrice: input.costPrice,
      actualRemainingBefore: input.actualRemainingBefore,
      supplierName: input.supplierName,
      notes: input.notes,
    };
  });

  await commitRecomputedChain(
    input.batch,
    modifiedList,
    null,
    {
      id: input.batch.id,
      supplierName: input.supplierName,
      notes: input.notes,
    },
    input.orders,
    input.productsById
  );
}

export async function deleteStockBatch(
  batch: StockBatch,
  orders: Order[],
  productsById: Map<string, Product>
): Promise<void> {
  if (!isFirebaseConfigured() || !db) {
    throw new Error('Firebase is not configured.');
  }

  const snap = await getDocs(
    query(collection(db, 'stock_batches'), where('targetKey', '==', batch.targetKey))
  );

  const remaining = snap.docs
    .filter((d) => d.id !== batch.id)
    .map((docSnap) => {
      const data = docSnap.data();
      return {
        ...data,
        id: docSnap.id,
        createdAt: toIsoString(data.createdAt),
      } as StockBatch;
    });

  await commitRecomputedChain(
    batch,
    remaining,
    batch.id,
    null,
    orders,
    productsById
  );
}
