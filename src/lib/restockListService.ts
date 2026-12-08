import { auth, db, isFirebaseConfigured } from './firebase';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { RestockOrderItem, RestockOrderMode, StoreDepartment } from '@/types';
import {
  applyRestockOrderReceipt,
  InventoryTargetInfo,
  resolveProductDepartment,
  roundMoney,
  roundQty,
} from './inventoryUtils';

const COLLECTION_NAME = 'restock_lists';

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

export async function getRestockOrderList(): Promise<RestockOrderItem[]> {
  if (!isFirebaseConfigured() || !db) return [];

  const colRef = collection(db, COLLECTION_NAME);
  const q = query(colRef, orderBy('createdAt', 'desc'));
  const snap = await getDocs(q);

  return snap.docs.map((docSnap) => {
    const data = docSnap.data();
    return {
      ...data,
      id: docSnap.id,
      createdAt: toIsoString(data.createdAt),
      updatedAt: toIsoString(data.updatedAt),
    } as RestockOrderItem;
  });
}

export interface CreateRestockOrderInput {
  target: InventoryTargetInfo;
  orderMode: RestockOrderMode;
  boxSize: number;
  orderedUnits: number;
  department?: StoreDepartment;
  supplierName?: string;
  notes?: string;
}

export async function createRestockOrderItem(input: CreateRestockOrderInput): Promise<RestockOrderItem> {
  if (!isFirebaseConfigured() || !db) {
    throw new Error('Firebase is not configured.');
  }

  const cleanBoxSize = input.orderMode === 'BOX' && input.boxSize > 1 ? Math.round(input.boxSize) : 1;
  const cleanUnits = Math.max(0, roundQty(input.orderedUnits));
  if (cleanUnits <= 0) {
    throw new Error('Ordered quantity must be greater than 0.');
  }
  const orderedBaseQty = roundQty(cleanUnits * cleanBoxSize);
  const currentUserEmail = auth?.currentUser?.email || auth?.currentUser?.uid || 'admin';

  const docRef = doc(collection(db, COLLECTION_NAME));
  const nowIso = new Date().toISOString();
  const resolvedDepartment =
    input.department ??
    resolveProductDepartment({
      targetKey: input.target.targetKey,
      productName: input.target.productName,
      category: input.target.category,
    });

  const payload: Record<string, unknown> = {
    id: docRef.id,
    targetKey: input.target.targetKey,
    trackingMode: input.target.trackingMode,
    groupId: input.target.groupId,
    productName: input.target.productName,
    variantLabel: input.target.variantLabel,
    unit: input.target.unit,
    department: resolvedDepartment,
    orderMode: input.orderMode,
    boxSize: cleanBoxSize,
    orderedUnits: cleanUnits,
    orderedBaseQty,
    receivedBaseQty: 0,
    totalPaidAmount: 0,
    status: 'PENDING',
    createdBy: currentUserEmail,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.target.productId) {
    payload.productId = input.target.productId;
  }
  if (
    input.target.mrpPerUnit !== null &&
    input.target.mrpPerUnit !== undefined &&
    Number.isFinite(input.target.mrpPerUnit)
  ) {
    payload.mrp = roundMoney(input.target.mrpPerUnit);
  }
  if (
    input.target.sellingPricePerUnit !== null &&
    input.target.sellingPricePerUnit !== undefined &&
    Number.isFinite(input.target.sellingPricePerUnit)
  ) {
    payload.sellingPrice = roundMoney(input.target.sellingPricePerUnit);
  }
  if (input.supplierName && input.supplierName.trim()) {
    payload.supplierName = input.supplierName.trim();
  }
  if (input.notes && input.notes.trim()) {
    payload.notes = input.notes.trim();
  }

  await setDoc(docRef, payload);

  return {
    id: docRef.id,
    targetKey: input.target.targetKey,
    trackingMode: input.target.trackingMode,
    productId: input.target.productId,
    groupId: input.target.groupId,
    productName: input.target.productName,
    variantLabel: input.target.variantLabel,
    unit: input.target.unit,
    department: resolvedDepartment,
    orderMode: input.orderMode,
    boxSize: cleanBoxSize,
    orderedUnits: cleanUnits,
    orderedBaseQty,
    receivedBaseQty: 0,
    totalPaidAmount: 0,
    status: 'PENDING',
    supplierName: input.supplierName?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    createdBy: currentUserEmail,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function updateRestockOrderQuantity(params: {
  id: string;
  orderMode: RestockOrderMode;
  boxSize: number;
  orderedUnits: number;
  supplierName?: string;
  notes?: string;
}): Promise<void> {
  if (!isFirebaseConfigured() || !db) {
    throw new Error('Firebase is not configured.');
  }

  const cleanBoxSize = params.orderMode === 'BOX' && params.boxSize > 1 ? Math.round(params.boxSize) : 1;
  const cleanUnits = Math.max(0, roundQty(params.orderedUnits));
  if (cleanUnits <= 0) {
    throw new Error('Ordered quantity must be greater than 0.');
  }
  const orderedBaseQty = roundQty(cleanUnits * cleanBoxSize);

  const ref = doc(db, COLLECTION_NAME, params.id);
  await updateDoc(ref, {
    orderMode: params.orderMode,
    boxSize: cleanBoxSize,
    orderedUnits: cleanUnits,
    orderedBaseQty,
    supplierName: params.supplierName?.trim() || '',
    notes: params.notes?.trim() || '',
    updatedAt: serverTimestamp(),
  });
}

export async function recordRestockOrderDelivery(params: {
  orderItemId: string;
  newlyReceivedBaseQty: number;
  billPaidAmount: number;
  forceComplete?: boolean;
}): Promise<void> {
  if (!isFirebaseConfigured() || !db) {
    throw new Error('Firebase is not configured.');
  }

  const firestore = db;
  const ref = doc(firestore, COLLECTION_NAME, params.orderItemId);

  await runTransaction(firestore, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;

    const current = snap.data() as RestockOrderItem;
    const calc = applyRestockOrderReceipt({
      orderedBaseQty: current.orderedBaseQty || 0,
      receivedBaseQtyBefore: current.receivedBaseQty || 0,
      newlyReceivedBaseQty: params.newlyReceivedBaseQty,
      forceComplete: params.forceComplete,
    });

    const nextPaid = roundMoney((current.totalPaidAmount || 0) + Math.max(0, params.billPaidAmount || 0));

    tx.update(ref, {
      receivedBaseQty: calc.receivedBaseQtyAfter,
      totalPaidAmount: nextPaid,
      status: calc.status,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function markRestockOrderCompleted(id: string): Promise<void> {
  if (!isFirebaseConfigured() || !db) {
    throw new Error('Firebase is not configured.');
  }
  await updateDoc(doc(db, COLLECTION_NAME, id), {
    status: 'COMPLETED',
    updatedAt: serverTimestamp(),
  });
}

export async function updateRestockOrderDepartment(
  id: string,
  department: StoreDepartment
): Promise<void> {
  if (!isFirebaseConfigured() || !db) {
    throw new Error('Firebase is not configured.');
  }
  await updateDoc(doc(db, COLLECTION_NAME, id), {
    department,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteRestockOrderItem(id: string): Promise<void> {
  if (!isFirebaseConfigured() || !db) {
    throw new Error('Firebase is not configured.');
  }
  await deleteDoc(doc(db, COLLECTION_NAME, id));
}
