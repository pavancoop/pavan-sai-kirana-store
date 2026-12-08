'use client';

import { useMemo, useState } from 'react';
import { Order, Product, ProductCostSummary, RestockOrderItem, StockBatch, StockEntryType } from '@/types';
import {
  BOX_SIZE_PRESETS,
  calculateBatchPreview,
  computeTargetLiveStock,
  CrossDeviceTargetPref,
  getRestockOrderRemainingUnits,
  InventoryTargetInfo,
  resolveEffectiveTargetPackMode,
  resolveRestockBoxCalculation,
  RestockCostInputMode,
  roundMoney,
  roundQty,
  saveBoxSizePreference,
} from '@/lib/inventoryUtils';
import { recordStockEntry } from '@/lib/inventoryService';
import { recordRestockOrderDelivery } from '@/lib/restockListService';
import { formatPriceDecimal } from '@/lib/utils';

interface QuickRestockModalProps {
  targets: InventoryTargetInfo[];
  batches: StockBatch[];
  orders: Order[];
  productsById: Map<string, Product>;
  costSummaries: Map<string, ProductCostSummary>;
  savedTargetPrefs?: Map<string, CrossDeviceTargetPref>;
  initialTarget?: InventoryTargetInfo | null;
  receivingOrderItem?: RestockOrderItem | null;
  initialSearch?: string;
  initialEntryType?: StockEntryType;
  onClose: () => void;
  onSaved: () => void;
}

export default function QuickRestockModal({
  targets,
  batches,
  orders,
  productsById,
  costSummaries,
  savedTargetPrefs,
  initialTarget = null,
  receivingOrderItem = null,
  initialSearch = '',
  initialEntryType = 'RESTOCK',
  onClose,
  onSaved,
}: QuickRestockModalProps) {
  const resolvedInitialTarget =
    initialTarget ??
    (receivingOrderItem
      ? targets.find((t) => t.targetKey === receivingOrderItem.targetKey) ?? null
      : null);

  const [selectedTarget, setSelectedTarget] = useState<InventoryTargetInfo | null>(
    resolvedInitialTarget
  );
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [entryType, setEntryType] = useState<StockEntryType>(
    receivingOrderItem ? 'RESTOCK' : initialEntryType
  );

  const initialEffectivePack = resolveEffectiveTargetPackMode({
    targetKey: resolvedInitialTarget?.targetKey,
    trackingMode: resolvedInitialTarget?.trackingMode,
    crossDevicePref: resolvedInitialTarget
      ? savedTargetPrefs?.get(resolvedInitialTarget.targetKey)
      : null,
  });
  const isOrderBox =
    Boolean(receivingOrderItem) &&
    receivingOrderItem?.orderMode === 'BOX' &&
    resolvedInitialTarget?.trackingMode === 'PACKAGED_VARIANT';
  const canInitialUseBox =
    isOrderBox ||
    (!receivingOrderItem && initialEffectivePack.orderMode === 'BOX');

  const initialRemaining = receivingOrderItem
    ? getRestockOrderRemainingUnits(receivingOrderItem)
    : null;

  const [packMode, setPackMode] = useState<'SINGLE' | 'BOX'>(canInitialUseBox ? 'BOX' : 'SINGLE');
  const [boxSizeStr, setBoxSizeStr] = useState(
    isOrderBox && receivingOrderItem && receivingOrderItem.boxSize > 1
      ? String(receivingOrderItem.boxSize)
      : String(initialEffectivePack.boxSize)
  );

  const [quantityStr, setQuantityStr] = useState(
    initialRemaining && initialRemaining.remainingUnits > 0
      ? String(initialRemaining.remainingUnits)
      : canInitialUseBox
      ? '1'
      : ''
  );
  const [costMode, setCostMode] = useState<RestockCostInputMode>('TOTAL');
  const [costInputStr, setCostInputStr] = useState('');
  const [remainingStr, setRemainingStr] = useState('0'); // Default 0 as requested
  const [supplierName, setSupplierName] = useState(receivingOrderItem?.supplierName ?? '');
  const [notes, setNotes] = useState('');
  const [forceCompleteOrder, setForceCompleteOrder] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredTargets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return targets.slice(0, 30);
    return targets
      .filter(
        (t) =>
          t.productName.toLowerCase().includes(q) ||
          t.variantLabel.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [targets, searchQuery]);

  const liveStatus = useMemo(() => {
    if (!selectedTarget) return null;
    return computeTargetLiveStock(selectedTarget, batches, orders, productsById);
  }, [selectedTarget, batches, orders, productsById]);

  const summary = selectedTarget ? costSummaries.get(selectedTarget.targetKey) : undefined;
  const previousCostPrice = summary?.latestCostPrice ?? null;

  const isPurchaseEntry = entryType === 'RESTOCK' || entryType === 'OPENING_STOCK';
  const isShelfCount = entryType === 'SHELF_COUNT';
  const supportsBoxMode = Boolean(selectedTarget && selectedTarget.trackingMode === 'PACKAGED_VARIANT');
  const isBoxMode = supportsBoxMode && packMode === 'BOX';

  const parsedRawQty = parseFloat(quantityStr);
  const parsedBoxSize = parseInt(boxSizeStr, 10);
  const effectiveBoxMultiplier = isBoxMode && Number.isFinite(parsedBoxSize) && parsedBoxSize > 0 ? parsedBoxSize : 1;
  const parsedCostRaw = parseFloat(costInputStr);
  const activeCostMode: RestockCostInputMode =
    !isBoxMode && costMode === 'BOX' ? 'UNIT' : costMode;

  const boxCalc = useMemo(
    () =>
      resolveRestockBoxCalculation({
        quantityInput: parsedRawQty,
        boxMultiplier: effectiveBoxMultiplier,
        costMode: activeCostMode,
        costInput: isPurchaseEntry && Number.isFinite(parsedCostRaw) && parsedCostRaw >= 0 ? parsedCostRaw : null,
      }),
    [parsedRawQty, effectiveBoxMultiplier, activeCostMode, isPurchaseEntry, parsedCostRaw]
  );

  const parsedQty = boxCalc.effectiveQuantity;
  const effectiveUnitCost = boxCalc.effectiveUnitCost;

  const parsedRemainingRaw = remainingStr.trim() === '' ? 0 : parseFloat(remainingStr);
  const parsedRemaining =
    isShelfCount && isBoxMode && Number.isFinite(parsedRemainingRaw)
      ? roundQty(parsedRemainingRaw * effectiveBoxMultiplier)
      : parsedRemainingRaw;

  const preview = useMemo(() => {
    if (!selectedTarget || !liveStatus) return null;
    try {
      const qtyForCalc = isShelfCount ? 0 : parsedQty;
      if (!isShelfCount && (!Number.isFinite(qtyForCalc) || qtyForCalc <= 0)) return null;
      if (isPurchaseEntry && (effectiveUnitCost === null || !Number.isFinite(effectiveUnitCost))) return null;
      if (!Number.isFinite(parsedRemaining) || parsedRemaining < 0) return null;

      return calculateBatchPreview({
        entryType,
        expectedBefore: liveStatus.expectedOnShelf,
        actualRemainingBefore: parsedRemaining,
        quantityInput: qtyForCalc,
        costPrice: effectiveUnitCost,
        previousCostPrice,
      });
    } catch {
      return null;
    }
  }, [
    selectedTarget,
    liveStatus,
    isShelfCount,
    parsedQty,
    isPurchaseEntry,
    effectiveUnitCost,
    parsedRemaining,
    entryType,
    previousCostPrice,
  ]);

  const handleSelectTarget = (target: InventoryTargetInfo) => {
    setSelectedTarget(target);
    setSearchQuery('');
    setError(null);
    setRemainingStr('0');
    const resolvedPack = resolveEffectiveTargetPackMode({
      targetKey: target.targetKey,
      trackingMode: target.trackingMode,
      crossDevicePref: savedTargetPrefs?.get(target.targetKey),
    });
    if (resolvedPack.orderMode === 'BOX') {
      setPackMode('BOX');
      setBoxSizeStr(String(resolvedPack.boxSize));
      if (!quantityStr.trim()) setQuantityStr('1');
      setCostMode('TOTAL');
    } else {
      setPackMode('SINGLE');
      setBoxSizeStr('12');
      setCostMode('TOTAL');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTarget || !liveStatus) {
      setError('Please select a product first.');
      return;
    }

    setError(null);

    if (!isShelfCount && (!Number.isFinite(parsedQty) || parsedQty <= 0)) {
      setError('Enter a valid quantity greater than 0.');
      return;
    }
    if (isBoxMode && (!Number.isFinite(parsedBoxSize) || parsedBoxSize < 1)) {
      setError('Enter a valid box / sheet size (1 or greater).');
      return;
    }
    if (isPurchaseEntry && (effectiveUnitCost === null || effectiveUnitCost < 0)) {
      setError('Enter a valid purchase price (₹).');
      return;
    }
    if ((isPurchaseEntry || isShelfCount) && (!Number.isFinite(parsedRemaining) || parsedRemaining < 0)) {
      setError('Remaining on shelf must be 0 or greater.');
      return;
    }

    const noteCount = isShelfCount ? parsedRemainingRaw : parsedRawQty;
    const effectiveNotes =
      notes.trim() ||
      (isBoxMode
        ? `${noteCount} box${noteCount === 1 ? '' : 'es'} × ${effectiveBoxMultiplier}`
        : '');

    try {
      setIsSaving(true);
      await recordStockEntry({
        target: selectedTarget,
        entryType,
        expectedBefore: liveStatus.expectedOnShelf,
        actualRemainingBefore: Number.isFinite(parsedRemaining) ? parsedRemaining : 0,
        quantityInput: isShelfCount ? 0 : parsedQty,
        costPrice: effectiveUnitCost,
        supplierName,
        notes: effectiveNotes,
      });
      if (receivingOrderItem && isPurchaseEntry && parsedQty > 0) {
        const billPaidAmount =
          effectiveUnitCost !== null ? roundMoney(effectiveUnitCost * parsedQty) : 0;
        await recordRestockOrderDelivery({
          orderItemId: receivingOrderItem.id,
          newlyReceivedBaseQty: parsedQty,
          billPaidAmount,
          forceComplete: forceCompleteOrder,
        });
      }
      if (supportsBoxMode) {
        saveBoxSizePreference(selectedTarget.targetKey, isBoxMode ? effectiveBoxMultiplier : null);
      }
      onSaved();
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save stock entry.';
      setError(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const marginInfo = useMemo(() => {
    if (!selectedTarget?.sellingPricePerUnit || effectiveUnitCost === null) return null;
    const profit = roundMoney(selectedTarget.sellingPricePerUnit - effectiveUnitCost);
    const pct =
      selectedTarget.sellingPricePerUnit > 0
        ? roundMoney((profit / selectedTarget.sellingPricePerUnit) * 100)
        : 0;
    return {
      sellingPrice: selectedTarget.sellingPricePerUnit,
      profit,
      pct,
    };
  }, [selectedTarget, effectiveUnitCost]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-xl max-h-[92vh] flex flex-col overflow-hidden border border-stone-200">
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-[#E2E8F0] bg-white">
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold text-[#0F172A]">
              {receivingOrderItem
                ? 'Receive Order List Delivery'
                : isPurchaseEntry
                ? 'Add / Restock Inventory'
                : 'Stock Count / Adjustment'}
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              {receivingOrderItem
                ? 'Adjust delivered quantity if needed & enter final bill paid'
                : 'Timestamped entry — supports same-day & multiple daily restocks'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-full text-[#475569]"
            aria-label="Close modal"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {/* Entry Type Tabs */}
          {!receivingOrderItem && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-stone-100 p-1 rounded-xl">
              {(
                [
                  { key: 'RESTOCK', label: '+ Restock' },
                  { key: 'SHELF_COUNT', label: 'Shelf Count' },
                  { key: 'OFFLINE_SALE', label: 'Offline Sale' },
                  { key: 'DAMAGE', label: 'Damage' },
                ] as { key: StockEntryType; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setEntryType(tab.key);
                    setError(null);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-colors ${
                    entryType === tab.key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {/* Product Selector */}
          {!selectedTarget ? (
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide">
                Select Product / Variant
              </label>
              <input
                type="text"
                autoFocus
                placeholder="Search by name (e.g. Freedom Oil, Toor Dal, Biyyam Rava)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full px-3 py-2.5 border border-stone-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#F98866]"
              />
              <div className="max-h-56 overflow-y-auto border border-stone-200 rounded-xl divide-y divide-stone-100">
                {filteredTargets.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-500">No matching products found.</div>
                ) : (
                  filteredTargets.map((t) => {
                    const s = costSummaries.get(t.targetKey);
                    return (
                      <button
                        key={t.targetKey}
                        type="button"
                        onClick={() => handleSelectTarget(t)}
                        className="w-full text-left px-3 py-2.5 hover:bg-orange-50/70 transition-colors flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="text-sm font-bold text-slate-900">{t.productName}</div>
                          <div className="text-xs text-slate-500">
                            {t.variantLabel} • {t.trackingMode === 'LOOSE_BULK' ? `Bulk (${t.unit})` : 'Packaged'}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          {s?.latestCostPrice !== null && s?.latestCostPrice !== undefined ? (
                            <span className="text-xs font-bold text-slate-700">
                              Last: {formatPriceDecimal(s.latestCostPrice)}/{t.unit}
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-slate-400">No cost yet</span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Selected Product Card */}
              <div className="bg-stone-50 border border-stone-200 rounded-xl p-3 flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-extrabold text-slate-900 text-sm sm:text-base">
                      {selectedTarget.productName}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-orange-100 text-[#c24b27] text-xs font-bold">
                      {selectedTarget.variantLabel}
                    </span>
                  </div>

                  {liveStatus?.isTracked && liveStatus.lastBatch ? (
                    <div className="mt-1.5 text-xs text-slate-600 space-y-0.5">
                      <div>
                        Last entry: <span className="font-semibold">{new Date(liveStatus.lastBatch.createdAt).toLocaleString()}</span>
                        {liveStatus.lastBatch.costPrice !== null && (
                          <> @ <span className="font-bold text-slate-800">{formatPriceDecimal(liveStatus.lastBatch.costPrice)}/{selectedTarget.unit}</span></>
                        )}
                      </div>
                      <div>
                        Online sold since then:{' '}
                        <span className="font-bold text-indigo-700">
                          {liveStatus.onlineSoldSinceLastBatch} {selectedTarget.unit}
                        </span>{' '}
                        • Expected on shelf:{' '}
                        <span className={`font-bold ${liveStatus.expectedOnShelf < 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                          {liveStatus.expectedOnShelf} {selectedTarget.unit}
                        </span>
                      </div>
                      {liveStatus.expectedOnShelf < 0 && (
                        <div className="text-[11px] text-amber-700 bg-amber-50 px-2 py-1 rounded mt-1">
                          Note: {Math.abs(liveStatus.expectedOnShelf)} {selectedTarget.unit} ordered online while tracked stock was 0.
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-1 text-xs text-slate-500">
                      First tracked stock entry for this {selectedTarget.trackingMode === 'LOOSE_BULK' ? 'loose bulk item' : 'product variant'}.
                    </div>
                  )}
                </div>

                {!initialTarget && !receivingOrderItem && (
                  <button
                    type="button"
                    onClick={() => setSelectedTarget(null)}
                    className="text-xs font-bold text-[#c24b27] hover:underline shrink-0"
                  >
                    Change
                  </button>
                )}
              </div>

              {receivingOrderItem && initialRemaining && (
                <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl text-xs text-[#92400E] space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                    <span>
                      📋 Ordered:{' '}
                      {receivingOrderItem.orderMode === 'BOX' && receivingOrderItem.boxSize > 1
                        ? `${receivingOrderItem.orderedUnits} boxes (${receivingOrderItem.orderedBaseQty} ${receivingOrderItem.unit})`
                        : `${receivingOrderItem.orderedBaseQty} ${receivingOrderItem.unit}`}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-white border border-[#FDE68A] text-[#B45309]">
                      Remaining: {initialRemaining.remainingBaseQty} {receivingOrderItem.unit}
                    </span>
                  </div>
                  {receivingOrderItem.receivedBaseQty > 0 && (
                    <div>
                      Already received so far: <strong>{receivingOrderItem.receivedBaseQty} {receivingOrderItem.unit}</strong>
                    </div>
                  )}
                  {receivingOrderItem.notes && (
                    <div className="text-[11px] text-[#78350F]">Note: {receivingOrderItem.notes}</div>
                  )}
                </div>
              )}

              {/* Box / Sheet Multiplier Toggle (Packaged Entries Across All Tabs) */}
              {supportsBoxMode && (
                <div className="p-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F172A]">
                      {isPurchaseEntry
                        ? 'How did stock arrive?'
                        : isShelfCount
                        ? 'How are you counting stock?'
                        : entryType === 'OFFLINE_SALE'
                        ? 'How was stock sold offline?'
                        : 'How are damaged units counted?'}
                    </span>
                    <div className="inline-flex rounded-xl border border-[#E2E8F0] p-0.5 bg-white text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setPackMode('SINGLE');
                          if (costMode === 'BOX') setCostMode('TOTAL');
                        }}
                        className={`px-3 py-1 rounded-lg font-bold transition-colors ${
                          !isBoxMode ? 'bg-[#0C831F] text-white' : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        Single (×1)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPackMode('BOX');
                          if (!isShelfCount && !quantityStr.trim()) setQuantityStr('1');
                          if (costMode === 'UNIT') setCostMode('TOTAL');
                        }}
                        className={`px-3 py-1 rounded-lg font-bold transition-colors ${
                          isBoxMode ? 'bg-[#0C831F] text-white' : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        Box / Sheet (×N)
                      </button>
                    </div>
                  </div>

                  {isBoxMode && (
                    <div className="space-y-2 pt-1 border-t border-[#E2E8F0]">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#475569]">Items per Box / Sheet:</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {BOX_SIZE_PRESETS.map((size) => (
                            <button
                              key={size}
                              type="button"
                              onClick={() => setBoxSizeStr(String(size))}
                              className={`px-2 py-1 rounded-lg border text-xs font-bold transition-colors ${
                                effectiveBoxMultiplier === size
                                  ? 'border-[#0C831F] bg-[#0C831F] text-white'
                                  : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#0C831F]/40'
                              }`}
                            >
                              ×{size}
                            </button>
                          ))}
                          <input
                            type="number"
                            min="1"
                            step="1"
                            aria-label="Custom items per box"
                            value={boxSizeStr}
                            onChange={(e) => setBoxSizeStr(e.target.value)}
                            className="w-16 px-2 py-1 rounded-lg border border-[#E2E8F0] bg-white text-xs font-extrabold text-[#0F172A] text-center focus:outline-none focus:ring-2 focus:ring-[#0C831F]"
                          />
                        </div>
                      </div>
                      <p className="text-[11px] font-semibold text-[#0C831F]">
                        Box size (×{effectiveBoxMultiplier}) will be remembered for this item on save.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Quantity Input */}
              {!isShelfCount && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-[#0F172A]">
                      {isPurchaseEntry
                        ? isBoxMode
                          ? 'Number of Boxes / Sheets Bought'
                          : `Quantity Bought (${selectedTarget.unit})`
                        : entryType === 'OFFLINE_SALE'
                        ? isBoxMode
                          ? 'Number of Boxes / Sheets Sold Offline'
                          : `Offline Quantity Sold (${selectedTarget.unit})`
                        : isBoxMode
                        ? 'Number of Damaged Boxes / Sheets'
                        : `Damaged / Expired Quantity (${selectedTarget.unit})`}
                    </label>
                    {selectedTarget.trackingMode === 'LOOSE_BULK' && isPurchaseEntry && (
                      <div className="flex items-center gap-1">
                        {[3, 5, 10].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setQuantityStr(String(preset))}
                            className="px-2 py-0.5 text-[11px] font-bold bg-[#FFF7ED] text-[#EA580C] border border-[#FED7AA] rounded-md hover:bg-[#FFEDD5]"
                          >
                            +{preset} {selectedTarget.unit}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      required
                      autoFocus
                      placeholder={
                        isBoxMode
                          ? 'e.g. 2'
                          : selectedTarget.trackingMode === 'LOOSE_BULK'
                          ? `e.g. 5 ${selectedTarget.unit}`
                          : 'e.g. 10'
                      }
                      value={quantityStr}
                      onChange={(e) => setQuantityStr(e.target.value)}
                      className="flex-1 px-3 py-2.5 border border-[#E2E8F0] rounded-xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0C831F]"
                    />
                    {isBoxMode && parsedQty > 0 && (
                      <div className="px-3 py-2.5 rounded-xl bg-[#ECFDF5] border border-[#BBF7D0] text-xs font-extrabold text-[#0C831F] shrink-0">
                        {parsedRawQty} × {effectiveBoxMultiplier} = {isPurchaseEntry ? '+' : '−'}{parsedQty} {selectedTarget.unit}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Purchase Price Input */}
              {isPurchaseEntry && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className="text-xs font-bold text-[#0F172A]">
                      {activeCostMode === 'BOX'
                        ? `Cost per Box / Sheet (₹ for ${effectiveBoxMultiplier} ${selectedTarget.unit})`
                        : activeCostMode === 'TOTAL'
                        ? 'Total Bill Amount Paid (₹)'
                        : `Purchase Price (₹ per ${selectedTarget.unit})`}
                    </label>
                    <div className="inline-flex rounded-lg border border-[#E2E8F0] p-0.5 bg-[#F8FAFC] text-[11px]">
                      <button
                        type="button"
                        onClick={() => setCostMode('UNIT')}
                        className={`px-2 py-0.5 rounded-md font-bold ${
                          activeCostMode === 'UNIT' ? 'bg-[#0C831F] text-white' : 'text-[#475569]'
                        }`}
                      >
                        Per {selectedTarget.unit}
                      </button>
                      {isBoxMode && (
                        <button
                          type="button"
                          onClick={() => setCostMode('BOX')}
                          className={`px-2 py-0.5 rounded-md font-bold ${
                            activeCostMode === 'BOX' ? 'bg-[#0C831F] text-white' : 'text-[#475569]'
                          }`}
                        >
                          Per Box
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setCostMode('TOTAL')}
                        className={`px-2 py-0.5 rounded-md font-bold ${
                          activeCostMode === 'TOTAL' ? 'bg-[#0C831F] text-white' : 'text-[#475569]'
                        }`}
                      >
                        Total ₹
                      </button>
                    </div>
                  </div>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    placeholder={
                      activeCostMode === 'BOX'
                        ? 'e.g. 108'
                        : activeCostMode === 'TOTAL'
                        ? 'e.g. 216'
                        : 'e.g. 9'
                    }
                    value={costInputStr}
                    onChange={(e) => setCostInputStr(e.target.value)}
                    className="w-full px-3 py-2.5 border border-[#E2E8F0] rounded-xl text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#0C831F]"
                  />
                  {effectiveUnitCost !== null && (activeCostMode === 'BOX' || activeCostMode === 'TOTAL') && (
                    <p className="text-xs text-[#475569] mt-1">
                      Calculated cost:{' '}
                      <span className="font-extrabold text-[#0F172A]">
                        {formatPriceDecimal(effectiveUnitCost)} / {selectedTarget.unit}
                      </span>
                      {parsedQty > 0 && (
                        <>
                          {' '}• Total:{' '}
                          <span className="font-extrabold text-[#0F172A]">
                            {formatPriceDecimal(roundMoney(effectiveUnitCost * parsedQty))}
                          </span>
                        </>
                      )}
                    </p>
                  )}
                </div>
              )}

              {/* Left on Shelf (Defaults to 0) */}
              {(isPurchaseEntry || isShelfCount) && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-[#0F172A]">
                      {isShelfCount
                        ? isBoxMode
                          ? 'Actual Boxes / Sheets on Shelf Right Now'
                          : `Actual Stock on Shelf Right Now (${selectedTarget.unit})`
                        : `Left on Shelf Before Adding (${selectedTarget.unit}) — Optional`}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRemainingStr('0')}
                        className="px-2 py-0.5 text-[11px] font-bold bg-[#F1F5F9] text-[#475569] rounded hover:bg-[#E2E8F0]"
                      >
                        0 (Sold out)
                      </button>
                      {liveStatus && liveStatus.expectedOnShelf > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextVal =
                              isShelfCount && isBoxMode
                                ? roundQty(liveStatus.expectedOnShelf / effectiveBoxMultiplier)
                                : liveStatus.expectedOnShelf;
                            setRemainingStr(String(nextVal));
                          }}
                          className="px-2 py-0.5 text-[11px] font-bold bg-[#EFF6FF] text-[#1D4ED8] rounded hover:bg-[#DBEAFE]"
                        >
                          Use Expected ({liveStatus.expectedOnShelf})
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0"
                      value={remainingStr}
                      onChange={(e) => setRemainingStr(e.target.value)}
                      className="flex-1 px-3 py-2 border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#0C831F]"
                    />
                    {isShelfCount && isBoxMode && (
                      <div className="px-3 py-2 rounded-xl bg-[#ECFDF5] border border-[#BBF7D0] text-xs font-extrabold text-[#0C831F] shrink-0">
                        {Number.isFinite(parsedRemainingRaw) ? parsedRemainingRaw : 0} × {effectiveBoxMultiplier} = {Number.isFinite(parsedRemaining) ? parsedRemaining : 0} {selectedTarget.unit}
                      </div>
                    )}
                  </div>
                  <p className="text-[11px] text-[#64748B] mt-1">
                    Leave as <strong>0</strong> if the previous stock sold out. Any difference from expected ({liveStatus?.expectedOnShelf ?? 0} {selectedTarget.unit}) is logged as offline sales.
                  </p>
                </div>
              )}

              {/* Supplier & Note */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {isPurchaseEntry && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Supplier (Optional)</label>
                    <input
                      type="text"
                      placeholder="e.g. Begum Bazar"
                      value={supplierName}
                      onChange={(e) => setSupplierName(e.target.value)}
                      className="w-full px-3 py-2 border border-stone-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#F98866]"
                    />
                  </div>
                )}
                <div className={isPurchaseEntry ? '' : 'sm:col-span-2'}>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Note (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. Morning delivery / Damaged packet"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#F98866]"
                  />
                </div>
              </div>

              {/* Partial Delivery Notice when receiving less than remaining ordered */}
              {receivingOrderItem &&
                isPurchaseEntry &&
                Number.isFinite(parsedQty) &&
                parsedQty > 0 &&
                roundQty(
                  receivingOrderItem.orderedBaseQty -
                    (receivingOrderItem.receivedBaseQty + parsedQty)
                ) > 0.001 && (
                  <div className="p-3 bg-[#FFF7ED] border border-[#FED7AA] rounded-xl space-y-2 text-xs">
                    <div className="font-bold text-[#9A3412]">
                      Partial delivery:{' '}
                      {roundQty(
                        receivingOrderItem.orderedBaseQty -
                          (receivingOrderItem.receivedBaseQty + parsedQty)
                      )}{' '}
                      {selectedTarget.unit} will remain pending on Order List.
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer text-[#7C2D12] font-semibold">
                      <input
                        type="checkbox"
                        checked={forceCompleteOrder}
                        onChange={(e) => setForceCompleteOrder(e.target.checked)}
                        className="w-4 h-4 rounded border-[#FB923C] text-[#0C831F] focus:ring-[#0C831F]"
                      />
                      <span>Mark item Completed anyway (don&apos;t wait for remaining balance)</span>
                    </label>
                  </div>
                )}

              {/* Live Impact Preview */}
              {preview && (
                <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 space-y-1.5 text-xs">
                  <div className="font-extrabold text-emerald-900 uppercase tracking-wide text-[11px]">
                    Preview Before Saving
                  </div>

                  {preview.costPrice !== null && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-700">Total Purchase Paid:</span>
                      <span className="font-bold text-slate-900">{formatPriceDecimal(preview.totalCost)}</span>
                    </div>
                  )}

                  {preview.costChangeAmount !== null && preview.previousCostPrice !== null && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-700">Price vs. Previous Batch:</span>
                      <span
                        className={`font-bold ${
                          preview.costChangeAmount > 0
                            ? 'text-red-600'
                            : preview.costChangeAmount < 0
                            ? 'text-emerald-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {formatPriceDecimal(preview.previousCostPrice)} → {formatPriceDecimal(preview.costPrice!)} (
                        {preview.costChangeAmount > 0 ? '+' : ''}
                        {formatPriceDecimal(preview.costChangeAmount)}
                        {preview.costChangePercent !== null ? ` / ${preview.costChangePercent > 0 ? '+' : ''}${preview.costChangePercent}%` : ''})
                      </span>
                    </div>
                  )}

                  {marginInfo && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-700">Est. Margin vs. Selling ({formatPriceDecimal(marginInfo.sellingPrice)}/{selectedTarget.unit}):</span>
                      <span className={`font-bold ${marginInfo.profit < 0 ? 'text-red-600' : 'text-emerald-800'}`}>
                        {formatPriceDecimal(marginInfo.profit)} ({marginInfo.pct}%)
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <span className="text-slate-700">Offline Sales Logged Now:</span>
                    <span className="font-bold text-slate-900">
                      {preview.impliedOfflineSold} {selectedTarget.unit}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-emerald-200/80">
                    <span className="font-bold text-slate-800">New Shelf Stock:</span>
                    <span className="font-black text-emerald-900 text-sm">
                      {preview.stockAfter} {selectedTarget.unit}
                    </span>
                  </div>
                </div>
              )}
            </>
          )}

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          {/* Footer */}
          <div className="pt-2 flex items-center justify-end gap-2 border-t border-stone-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-bold text-slate-700 bg-white border border-stone-300 rounded-xl hover:bg-stone-50"
            >
              Cancel
            </button>
            {selectedTarget && (
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 text-sm font-extrabold text-white bg-[#0C831F] hover:bg-[#076316] rounded-xl shadow-sm disabled:opacity-50"
              >
                {isSaving
                  ? 'Saving...'
                  : isBoxMode && isShelfCount && Number.isFinite(parsedRemaining)
                  ? `Save Shelf (${parsedRemaining} ${selectedTarget.unit})`
                  : isBoxMode && parsedQty > 0
                  ? `Save ${isPurchaseEntry ? '+' : '−'}${parsedQty} ${selectedTarget.unit}`
                  : 'Save Stock Entry'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
