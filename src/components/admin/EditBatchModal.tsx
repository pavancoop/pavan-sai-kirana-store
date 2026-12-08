'use client';

import { useMemo, useState } from 'react';
import { Order, Product, StockBatch } from '@/types';
import { roundMoney, roundQty } from '@/lib/inventoryUtils';
import { updateStockBatch } from '@/lib/inventoryService';
import { formatPriceDecimal } from '@/lib/utils';

interface EditBatchModalProps {
  batch: StockBatch;
  orders: Order[];
  productsById: Map<string, Product>;
  onClose: () => void;
  onSaved: () => void;
}

export default function EditBatchModal({
  batch,
  orders,
  productsById,
  onClose,
  onSaved,
}: EditBatchModalProps) {
  const isPurchase = batch.entryType === 'RESTOCK' || batch.entryType === 'OPENING_STOCK';
  const isShelfCount = batch.entryType === 'SHELF_COUNT';

  const [quantityStr, setQuantityStr] = useState(
    isShelfCount ? '0' : String(Math.abs(batch.quantityAdded))
  );
  const [costMode, setCostMode] = useState<'UNIT' | 'TOTAL'>('UNIT');
  const [costInputStr, setCostInputStr] = useState(
    batch.costPrice !== null ? String(batch.costPrice) : ''
  );
  const [remainingStr, setRemainingStr] = useState(String(batch.actualRemainingBefore ?? 0));
  const [supplierName, setSupplierName] = useState(batch.supplierName || '');
  const [notes, setNotes] = useState(batch.notes || '');

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedQty = parseFloat(quantityStr);
  const parsedCostRaw = parseFloat(costInputStr);
  const parsedRemaining = remainingStr.trim() === '' ? 0 : parseFloat(remainingStr);

  const effectiveUnitCost = useMemo(() => {
    if (!isPurchase) return null;
    if (!Number.isFinite(parsedCostRaw) || parsedCostRaw < 0) return null;
    if (costMode === 'UNIT') return roundMoney(parsedCostRaw);
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) return null;
    return roundMoney(parsedCostRaw / parsedQty);
  }, [isPurchase, parsedCostRaw, costMode, parsedQty]);

  const previewSummary = useMemo(() => {
    if (isPurchase) {
      if (!Number.isFinite(parsedQty) || parsedQty <= 0 || effectiveUnitCost === null) return null;
      const rem = Number.isFinite(parsedRemaining) && parsedRemaining >= 0 ? parsedRemaining : 0;
      return {
        unitCost: effectiveUnitCost,
        totalPaid: roundMoney(parsedQty * effectiveUnitCost),
        stockAfter: roundQty(rem + parsedQty),
      };
    }
    return null;
  }, [isPurchase, parsedQty, effectiveUnitCost, parsedRemaining]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isShelfCount && (!Number.isFinite(parsedQty) || parsedQty <= 0)) {
      setError('Enter a valid quantity greater than 0.');
      return;
    }
    if (isPurchase && (effectiveUnitCost === null || effectiveUnitCost < 0)) {
      setError('Enter a valid purchase price.');
      return;
    }
    if ((isPurchase || isShelfCount) && (!Number.isFinite(parsedRemaining) || parsedRemaining < 0)) {
      setError('Remaining on shelf must be 0 or greater.');
      return;
    }

    try {
      setIsSaving(true);
      await updateStockBatch({
        batch,
        quantityInput: isShelfCount ? 0 : parsedQty,
        costPrice: effectiveUnitCost,
        actualRemainingBefore: Number.isFinite(parsedRemaining) ? parsedRemaining : 0,
        supplierName,
        notes,
        orders,
        productsById,
      });
      onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update stock entry.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-hidden border border-stone-200">
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-stone-200 bg-stone-50">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Edit Stock Entry</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {batch.productName} ({batch.variantLabel}) • {new Date(batch.createdAt).toLocaleString()}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 hover:bg-stone-200 rounded-full text-slate-500"
            aria-label="Close modal"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
          {!isShelfCount && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Quantity ({batch.unit})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                required
                value={quantityStr}
                onChange={(e) => setQuantityStr(e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#F98866]"
              />
            </div>
          )}

          {isPurchase && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-700">
                  {costMode === 'UNIT'
                    ? `Purchase Price (₹ per ${batch.unit})`
                    : 'Total Bill Amount Paid (₹)'}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setCostMode(costMode === 'UNIT' ? 'TOTAL' : 'UNIT');
                    setCostInputStr('');
                  }}
                  className="text-[11px] font-bold text-indigo-600 hover:underline"
                >
                  {costMode === 'UNIT'
                    ? 'Switch to Total Bill ₹'
                    : `Switch to ₹ per ${batch.unit}`}
                </button>
              </div>
              <input
                type="number"
                step="any"
                min="0"
                required
                placeholder={costMode === 'UNIT' ? 'e.g. 56' : 'e.g. 280'}
                value={costInputStr}
                onChange={(e) => setCostInputStr(e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#F98866]"
              />
              {costMode === 'TOTAL' && effectiveUnitCost !== null && (
                <p className="text-xs text-slate-600 mt-1">
                  Calculated unit cost:{' '}
                  <strong className="text-slate-900">
                    {formatPriceDecimal(effectiveUnitCost)} / {batch.unit}
                  </strong>
                </p>
              )}
            </div>
          )}

          {(isPurchase || isShelfCount) && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isShelfCount
                  ? `Actual Stock on Shelf (${batch.unit})`
                  : `Left on Shelf Before Adding (${batch.unit})`}
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={remainingStr}
                onChange={(e) => setRemainingStr(e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#F98866]"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {isPurchase && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Supplier</label>
                <input
                  type="text"
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#F98866]"
                />
              </div>
            )}
            <div className={isPurchase ? '' : 'sm:col-span-2'}>
              <label className="block text-xs font-bold text-slate-700 mb-1">Note</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#F98866]"
              />
            </div>
          </div>

          {previewSummary && (
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-700">Updated Cost / {batch.unit}:</span>
                <strong className="text-slate-900">{formatPriceDecimal(previewSummary.unitCost)}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-700">Updated Total Paid:</span>
                <strong className="text-slate-900">{formatPriceDecimal(previewSummary.totalPaid)}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-700">Shelf Stock After Entry:</span>
                <strong className="text-emerald-800">
                  {previewSummary.stockAfter} {batch.unit}
                </strong>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          <div className="pt-2 flex justify-end gap-2 border-t border-stone-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-bold text-slate-700 bg-white border border-stone-300 rounded-xl hover:bg-stone-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2 text-sm font-extrabold text-white bg-slate-900 hover:bg-slate-800 rounded-xl disabled:opacity-50"
            >
              {isSaving ? 'Updating...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
