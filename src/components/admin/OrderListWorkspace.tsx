'use client';

import { useMemo, useState } from 'react';
import { RestockOrderItem, RestockOrderMode, StoreDepartment } from '@/types';
import {
  BOX_SIZE_PRESETS,
  CrossDeviceTargetPref,
  formatRestockOrderWhatsappText,
  getRestockOrderRemainingUnits,
  InventoryTargetInfo,
  resolveEffectiveTargetPackMode,
  resolveProductDepartment,
  resolveRestockItemDepartment,
  roundQty,
  saveBoxSizePreference,
  saveDepartmentPreference,
  TargetLiveStockStatus,
} from '@/lib/inventoryUtils';
import {
  createRestockOrderItem,
  deleteRestockOrderItem,
  markRestockOrderCompleted,
  updateRestockOrderDepartment,
} from '@/lib/restockListService';
import { formatPriceDecimal } from '@/lib/utils';

type PickerFilter = 'ALL' | 'LOW' | 'LOOSE' | 'PACKAGED';
export type OrderListSubTab = 'BUILDER' | 'LIST';

const DEPT_OPTIONS: {
  key: StoreDepartment;
  label: string;
  icon: string;
  activeClass: string;
}[] = [
  {
    key: 'KIRANAM',
    label: 'Kiranam',
    icon: '🌾',
    activeClass: 'bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A] shadow-2xs',
  },
  {
    key: 'GENERAL',
    label: 'General',
    icon: '🧴',
    activeClass: 'bg-[#DBEAFE] text-[#1E40AF] border border-[#BFDBFE] shadow-2xs',
  },
  {
    key: 'POOJA',
    label: 'Pooja',
    icon: '🪔',
    activeClass: 'bg-[#FFEDD5] text-[#9A3412] border border-[#FED7AA] shadow-2xs',
  },
];

interface StockRowTarget {
  target: InventoryTargetInfo;
  live: TargetLiveStockStatus;
}

interface OrderListWorkspaceProps {
  stockRows: StockRowTarget[];
  targets: InventoryTargetInfo[];
  restockOrderItems: RestockOrderItem[];
  savedTargetPrefs: Map<string, CrossDeviceTargetPref>;
  orderListError: string | null;
  subTab: OrderListSubTab;
  onSubTabChange: (sub: OrderListSubTab) => void;
  onReceiveOrderItem: (
    item: RestockOrderItem,
    matchingTarget: InventoryTargetInfo | null
  ) => void;
  onRefresh: () => Promise<void>;
}

export default function OrderListWorkspace({
  stockRows,
  targets,
  restockOrderItems,
  savedTargetPrefs,
  orderListError,
  subTab,
  onSubTabChange,
  onReceiveOrderItem,
  onRefresh,
}: OrderListWorkspaceProps) {
  // Product Picker state
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerFilter, setPickerFilter] = useState<PickerFilter>('ALL');
  const [pickerDeptFilter, setPickerDeptFilter] = useState<StoreDepartment | 'ALL'>('ALL');
  const [draftDepts, setDraftDepts] = useState<Record<string, StoreDepartment>>({});
  const [draftModes, setDraftModes] = useState<Record<string, RestockOrderMode>>({});
  const [draftBoxSizes, setDraftBoxSizes] = useState<Record<string, string>>({});
  const [draftQtys, setDraftQtys] = useState<Record<string, string>>({});
  const [addingTargetKey, setAddingTargetKey] = useState<string | null>(null);
  const [pickerToast, setPickerToast] = useState<string | null>(null);
  const [pickerError, setPickerError] = useState<string | null>(null);

  // Active Order List state
  const [statusFilter, setStatusFilter] = useState<'OPEN' | 'COMPLETED'>('OPEN');
  const [listDeptFilter, setListDeptFilter] = useState<StoreDepartment | 'ALL'>('ALL');
  const [listSearch, setListSearch] = useState('');
  const [copiedList, setCopiedList] = useState(false);
  const [updatingOrderItemId, setUpdatingOrderItemId] = useState<string | null>(null);

  const targetsByKey = useMemo(
    () => new Map(targets.map((t) => [t.targetKey, t])),
    [targets]
  );

  const getRowDepartment = (target: InventoryTargetInfo): StoreDepartment =>
    draftDepts[target.targetKey] ??
    resolveProductDepartment({
      targetKey: target.targetKey,
      productName: target.productName,
      category: target.category,
      crossDevicePref: savedTargetPrefs.get(target.targetKey),
    });

  const openOrderCount = useMemo(
    () =>
      restockOrderItems.filter(
        (i) => i.status === 'PENDING' || i.status === 'PARTIAL'
      ).length,
    [restockOrderItems]
  );

  const completedOrderCount = useMemo(
    () => restockOrderItems.filter((i) => i.status === 'COMPLETED').length,
    [restockOrderItems]
  );

  const openRemainingByTargetKey = useMemo(() => {
    const map = new Map<string, { remainingBaseQty: number; unit: string }>();
    for (const item of restockOrderItems) {
      if (item.status !== 'PENDING' && item.status !== 'PARTIAL') continue;
      const { remainingBaseQty } = getRestockOrderRemainingUnits(item);
      const prev = map.get(item.targetKey);
      map.set(item.targetKey, {
        remainingBaseQty: roundQty((prev?.remainingBaseQty ?? 0) + remainingBaseQty),
        unit: item.unit,
      });
    }
    return map;
  }, [restockOrderItems]);

  const filteredPickerRows = useMemo(() => {
    const tokens = pickerSearch
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    return stockRows.filter((row) => {
      if (pickerFilter === 'LOW') {
        if (!row.live.isTracked || row.live.expectedOnShelf > 2) return false;
      } else if (pickerFilter === 'LOOSE') {
        if (row.target.trackingMode !== 'LOOSE_BULK') return false;
      } else if (pickerFilter === 'PACKAGED') {
        if (row.target.trackingMode !== 'PACKAGED_VARIANT') return false;
      }

      if (pickerDeptFilter !== 'ALL') {
        const dept =
          draftDepts[row.target.targetKey] ??
          resolveProductDepartment({
            targetKey: row.target.targetKey,
            productName: row.target.productName,
            category: row.target.category,
            crossDevicePref: savedTargetPrefs.get(row.target.targetKey),
          });
        if (dept !== pickerDeptFilter) return false;
      }

      if (tokens.length === 0) return true;
      const mrpToken =
        row.target.mrpPerUnit !== null &&
        row.target.mrpPerUnit !== undefined
          ? String(row.target.mrpPerUnit)
          : '';
      const priceToken =
        row.target.sellingPricePerUnit !== null &&
        row.target.sellingPricePerUnit !== undefined
          ? String(row.target.sellingPricePerUnit)
          : '';
      const haystack =
        `${row.target.productName} ${mrpToken} ${priceToken} ${row.target.variantLabel}`.toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [stockRows, pickerSearch, pickerFilter, pickerDeptFilter, draftDepts, savedTargetPrefs]);

  const listDeptCounts = useMemo(() => {
    const counts = { ALL: 0, KIRANAM: 0, GENERAL: 0, POOJA: 0 };
    for (const item of restockOrderItems) {
      const isOpen = item.status === 'PENDING' || item.status === 'PARTIAL';
      if (statusFilter === 'OPEN' && !isOpen) continue;
      if (statusFilter === 'COMPLETED' && isOpen) continue;
      const dept = resolveRestockItemDepartment(
        item,
        targetsByKey.get(item.targetKey)
      );
      counts.ALL += 1;
      counts[dept] += 1;
    }
    return counts;
  }, [restockOrderItems, statusFilter, targetsByKey]);

  const filteredOrderItems = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return restockOrderItems.filter((item) => {
      const isOpen = item.status === 'PENDING' || item.status === 'PARTIAL';
      if (statusFilter === 'OPEN' && !isOpen) return false;
      if (statusFilter === 'COMPLETED' && isOpen) return false;
      if (listDeptFilter !== 'ALL') {
        const dept = resolveRestockItemDepartment(
          item,
          targetsByKey.get(item.targetKey)
        );
        if (dept !== listDeptFilter) return false;
      }
      if (!q) return true;
      return (
        item.productName.toLowerCase().includes(q) ||
        item.variantLabel.toLowerCase().includes(q) ||
        (item.supplierName || '').toLowerCase().includes(q) ||
        (item.notes || '').toLowerCase().includes(q)
      );
    });
  }, [restockOrderItems, statusFilter, listDeptFilter, listSearch, targetsByKey]);

  const whatsappChecklistText = useMemo(
    () => formatRestockOrderWhatsappText(restockOrderItems, targets, listDeptFilter),
    [restockOrderItems, targets, listDeptFilter]
  );

  const openDeptCounts = useMemo(() => {
    const counts = { KIRANAM: 0, GENERAL: 0, POOJA: 0 };
    for (const item of restockOrderItems) {
      if (item.status !== 'PENDING' && item.status !== 'PARTIAL') continue;
      const dept = resolveRestockItemDepartment(
        item,
        targetsByKey.get(item.targetKey)
      );
      counts[dept] += 1;
    }
    return counts;
  }, [restockOrderItems, targetsByKey]);

  const getRowModeAndBox = (target: InventoryTargetInfo) => {
    const supportsBox = target.trackingMode === 'PACKAGED_VARIANT';
    const resolvedPack = resolveEffectiveTargetPackMode({
      targetKey: target.targetKey,
      trackingMode: target.trackingMode,
      crossDevicePref: savedTargetPrefs.get(target.targetKey),
    });
    const mode: RestockOrderMode = supportsBox
      ? draftModes[target.targetKey] ?? resolvedPack.orderMode
      : 'SINGLE';
    const boxSizeStr =
      draftBoxSizes[target.targetKey] ?? String(resolvedPack.boxSize);
    const parsedBoxSize = parseInt(boxSizeStr, 10);
    const effectiveBoxSize =
      mode === 'BOX' && Number.isFinite(parsedBoxSize) && parsedBoxSize >= 2
        ? parsedBoxSize
        : 1;
    return { supportsBox, mode, boxSizeStr, parsedBoxSize, effectiveBoxSize };
  };

  const handleAddRowToOrderList = async (target: InventoryTargetInfo) => {
    setPickerError(null);
    const { supportsBox, mode, parsedBoxSize, effectiveBoxSize } =
      getRowModeAndBox(target);
    const isBox = supportsBox && mode === 'BOX';

    const qtyRaw = (draftQtys[target.targetKey] ?? '').trim();
    const parsedQty = parseFloat(qtyRaw);
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setPickerError(
        `Enter a quantity greater than 0 for "${target.productName} (${target.variantLabel})".`
      );
      return;
    }

    if (isBox && (!Number.isFinite(parsedBoxSize) || parsedBoxSize < 2)) {
      setPickerError(
        `Box size must be at least 2 for "${target.productName} (${target.variantLabel})".`
      );
      return;
    }

    try {
      setAddingTargetKey(target.targetKey);
      const validUnits = roundQty(parsedQty);
      const dept = getRowDepartment(target);
      await createRestockOrderItem({
        target,
        orderMode: isBox ? 'BOX' : 'SINGLE',
        boxSize: isBox ? parsedBoxSize : 1,
        orderedUnits: validUnits,
        department: dept,
      });
      saveDepartmentPreference(target.targetKey, dept);

      if (supportsBox) {
        saveBoxSizePreference(
          target.targetKey,
          isBox ? parsedBoxSize : null
        );
      }

      setDraftQtys((prev) => ({ ...prev, [target.targetKey]: '' }));
      const totalAddedBase = isBox
        ? roundQty(validUnits * effectiveBoxSize)
        : validUnits;
      const deptLabel =
        DEPT_OPTIONS.find((d) => d.key === dept)?.label ?? dept;
      setPickerToast(
        `✓ Added ${target.productName} (${
          isBox
            ? `${validUnits} ${validUnits === 1 ? 'box' : 'boxes'} = ${totalAddedBase} ${target.unit}`
            : `${totalAddedBase} ${target.unit}`
        }) → ${deptLabel}`
      );
      setTimeout(() => setPickerToast(null), 2800);
      await onRefresh();
    } catch (err: unknown) {
      setPickerError(
        err instanceof Error
          ? err.message
          : 'Failed to add item to restock_lists.'
      );
    } finally {
      setAddingTargetKey(null);
    }
  };

  const handleCopyOrderList = async (overrideDept?: StoreDepartment | 'ALL') => {
    const text =
      overrideDept !== undefined
        ? formatRestockOrderWhatsappText(restockOrderItems, targets, overrideDept)
        : whatsappChecklistText;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedList(true);
      setTimeout(() => setCopiedList(false), 2000);
    } catch {
      alert(text);
    }
  };

  const handleChangeOrderItemDepartment = async (
    item: RestockOrderItem,
    nextDept: StoreDepartment
  ) => {
    try {
      setUpdatingOrderItemId(item.id);
      saveDepartmentPreference(item.targetKey, nextDept);
      await updateRestockOrderDepartment(item.id, nextDept);
      await onRefresh();
    } catch (err: unknown) {
      alert(
        err instanceof Error ? err.message : 'Failed to switch item list bucket.'
      );
    } finally {
      setUpdatingOrderItemId(null);
    }
  };

  const handleMarkOrderCompleted = async (item: RestockOrderItem) => {
    if (
      !confirm(
        `Mark "${item.productName} (${item.variantLabel})" as Completed without waiting for the remaining quantity?`
      )
    ) {
      return;
    }
    try {
      setUpdatingOrderItemId(item.id);
      await markRestockOrderCompleted(item.id);
      await onRefresh();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to update order item.');
    } finally {
      setUpdatingOrderItemId(null);
    }
  };

  const handleDeleteOrderItem = async (item: RestockOrderItem) => {
    if (
      !confirm(
        `Remove "${item.productName} (${item.variantLabel})" from the Restock Order List?`
      )
    ) {
      return;
    }
    try {
      setUpdatingOrderItemId(item.id);
      await deleteRestockOrderItem(item.id);
      await onRefresh();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to delete order item.');
    } finally {
      setUpdatingOrderItemId(null);
    }
  };

  return (
    <div className="space-y-4">
      {orderListError && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl text-xs text-amber-900 space-y-1.5">
          <div className="font-extrabold text-sm">
            ⚠️ Firestore Permission Required for Order List
          </div>
          <p>{orderListError}</p>
          <pre className="p-2.5 bg-white border border-amber-200 rounded-xl font-mono text-[11px] overflow-x-auto">
{`match /restock_lists/{docId} {
  allow read, write: if request.auth != null;
}`}
          </pre>
        </div>
      )}

      {/* Sub-Mode Switcher: Pick Items to Order vs Current Order List */}
      <div className="bg-white border border-[#E2E8F0] rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
        <div className="inline-flex bg-[#F1F5F9] p-1 rounded-xl self-start">
          <button
            type="button"
            onClick={() => onSubTabChange('BUILDER')}
            className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-extrabold transition-all ${
              subTab === 'BUILDER'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            🛒 Pick Items to Order
          </button>
          <button
            type="button"
            onClick={() => onSubTabChange('LIST')}
            className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-extrabold transition-all inline-flex items-center gap-2 ${
              subTab === 'LIST'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <span>📋 Current Order List</span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-black bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]">
              {openOrderCount}
            </span>
          </button>
        </div>

        {subTab === 'BUILDER' && (
          <div className="flex flex-wrap items-center gap-2">
            {pickerToast && (
              <span className="px-3 py-1.5 rounded-full text-xs font-extrabold bg-[#DCFCE7] text-[#0C831F]">
                {pickerToast}
              </span>
            )}
            <button
              type="button"
              onClick={() => onSubTabChange('LIST')}
              className="px-4 py-2 bg-[#0C831F] hover:bg-[#076316] text-white rounded-full text-xs font-extrabold shadow-xs"
            >
              View &amp; Share Order List →
            </button>
          </div>
        )}
      </div>

      {/* SUB-VIEW A: PRODUCT PICKER (Only Useful Info) */}
      {subTab === 'BUILDER' && (
        <div className="space-y-3">
          {pickerError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700">
              {pickerError}
            </div>
          )}

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-md">
              <input
                type="text"
                placeholder="Search name, price, or weight (e.g. good day 5, 3 roses 41 250g)..."
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                className="w-full pl-3.5 pr-8 py-2.5 bg-white border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#0C831F]"
              />
              {pickerSearch && (
                <button
                  type="button"
                  onClick={() => setPickerSearch('')}
                  className="absolute right-2.5 top-2.5 text-xs font-bold text-slate-400 hover:text-slate-600 px-1"
                  aria-label="Clear search"
                >
                  ✕
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center gap-1 bg-white border border-[#E2E8F0] rounded-full p-0.5">
                <button
                  type="button"
                  onClick={() => setPickerDeptFilter('ALL')}
                  className={`px-2.5 py-1 rounded-full text-xs font-extrabold transition-colors ${
                    pickerDeptFilter === 'ALL'
                      ? 'bg-[#0F172A] text-white'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  All Buckets
                </button>
                {DEPT_OPTIONS.map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => setPickerDeptFilter(d.key)}
                    className={`px-2.5 py-1 rounded-full text-xs font-extrabold transition-colors ${
                      pickerDeptFilter === d.key
                        ? d.activeClass
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    {d.icon} {d.label}
                  </button>
                ))}
              </div>

              {(
                [
                  { key: 'ALL', label: 'All' },
                  { key: 'LOW', label: 'Low Stock' },
                  { key: 'LOOSE', label: 'Loose' },
                  { key: 'PACKAGED', label: 'Packaged' },
                ] as { key: PickerFilter; label: string }[]
              ).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setPickerFilter(f.key)}
                  className={`px-3 py-1.5 rounded-full text-xs font-extrabold border transition-colors ${
                    pickerFilter === f.key
                      ? 'bg-[#0C831F] border-[#0C831F] text-white'
                      : 'bg-white border-[#E2E8F0] text-[#475569] hover:bg-slate-50'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                    <th className="p-3.5">Product • MRP • Weight</th>
                    <th className="p-3.5">Shelf Stock</th>
                    <th className="p-3.5">Order Mode &amp; Pack Size</th>
                    <th className="p-3.5">Qty to Order</th>
                    <th className="p-3.5 text-right">Quick Add</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] text-sm">
                  {filteredPickerRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-slate-500">
                        No products match your search or filter.
                      </td>
                    </tr>
                  ) : (
                    filteredPickerRows.map(({ target, live }) => {
                      const {
                        supportsBox,
                        mode,
                        boxSizeStr,
                        effectiveBoxSize,
                      } = getRowModeAndBox(target);
                      const isBox = supportsBox && mode === 'BOX';
                      const qtyStr = draftQtys[target.targetKey] ?? '';
                      const parsedQty = parseFloat(qtyStr);
                      const validQty =
                        Number.isFinite(parsedQty) && parsedQty > 0
                          ? roundQty(parsedQty)
                          : 0;
                      const convertedBase = isBox
                        ? roundQty(validQty * effectiveBoxSize)
                        : validQty;
                      const existingOpen = openRemainingByTargetKey.get(
                        target.targetKey
                      );
                      const isAddingThis = addingTargetKey === target.targetKey;
                      const currentDept = getRowDepartment(target);

                      return (
                        <tr
                          key={target.targetKey}
                          className="hover:bg-[#F8FAFC] transition-colors"
                        >
                          <td className="p-3.5">
                            <div className="font-bold text-[#0F172A]">
                              {target.productName}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              {(target.mrpPerUnit ?? target.sellingPricePerUnit) !== null && (
                                <>
                                  <span className="px-2 py-0.5 rounded-md bg-[#ECFDF5] border border-[#BBF7D0] text-xs font-extrabold text-[#0C831F]">
                                    MRP{' '}
                                    {formatPriceDecimal(
                                      (target.mrpPerUnit ?? target.sellingPricePerUnit)!
                                    )}
                                    {target.trackingMode === 'LOOSE_BULK'
                                      ? `/${target.unit}`
                                      : ''}
                                  </span>
                                  <span className="text-xs text-slate-400 font-bold">-</span>
                                </>
                              )}
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-xs font-semibold text-slate-700">
                                {target.variantLabel}
                              </span>
                              {existingOpen && (
                                <span className="px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#B45309] text-[11px] font-extrabold">
                                  On list: {existingOpen.remainingBaseQty}{' '}
                                  {existingOpen.unit} left
                                </span>
                              )}
                            </div>
                            <div className="mt-1.5 inline-flex bg-[#F1F5F9] rounded-lg p-0.5 gap-0.5">
                              {DEPT_OPTIONS.map((d) => (
                                <button
                                  key={d.key}
                                  type="button"
                                  onClick={() => {
                                    setDraftDepts((prev) => ({
                                      ...prev,
                                      [target.targetKey]: d.key,
                                    }));
                                    saveDepartmentPreference(target.targetKey, d.key);
                                  }}
                                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-extrabold transition-colors ${
                                    currentDept === d.key
                                      ? d.activeClass
                                      : 'text-[#64748B] hover:text-[#0F172A]'
                                  }`}
                                >
                                  {d.icon} {d.label}
                                </button>
                              ))}
                            </div>
                          </td>

                          <td className="p-3.5">
                            {live.isTracked ? (
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
                                  live.expectedOnShelf <= 0
                                    ? 'bg-red-50 text-red-600'
                                    : live.expectedOnShelf <= 2
                                    ? 'bg-amber-50 text-amber-700'
                                    : 'bg-[#DCFCE7] text-[#0C831F]'
                                }`}
                              >
                                {live.expectedOnShelf} {target.unit}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400">
                                Untracked
                              </span>
                            )}
                          </td>

                          <td className="p-3.5">
                            {!supportsBox ? (
                              <span className="inline-block px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-bold text-[#64748B]">
                                Bulk ({target.unit})
                              </span>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <div className="inline-flex bg-[#F1F5F9] rounded-lg p-0.5 text-[11px] font-bold">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDraftModes((prev) => ({
                                        ...prev,
                                        [target.targetKey]: 'SINGLE',
                                      }))
                                    }
                                    className={`px-2 py-1 rounded-md transition-colors ${
                                      !isBox
                                        ? 'bg-white text-[#0F172A] shadow-2xs'
                                        : 'text-[#64748B] hover:text-[#0F172A]'
                                    }`}
                                  >
                                    Single
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDraftModes((prev) => ({
                                        ...prev,
                                        [target.targetKey]: 'BOX',
                                      }))
                                    }
                                    className={`px-2 py-1 rounded-md transition-colors ${
                                      isBox
                                        ? 'bg-[#0C831F] text-white shadow-2xs'
                                        : 'text-[#64748B] hover:text-[#0F172A]'
                                    }`}
                                  >
                                    Box ×N
                                  </button>
                                </div>

                                {isBox && (
                                  <div className="inline-flex items-center gap-1">
                                    <input
                                      type="number"
                                      min="2"
                                      step="1"
                                      value={boxSizeStr}
                                      onChange={(e) =>
                                        setDraftBoxSizes((prev) => ({
                                          ...prev,
                                          [target.targetKey]: e.target.value,
                                        }))
                                      }
                                      className="w-14 px-1.5 py-1 bg-white border border-[#E2E8F0] rounded-lg text-xs font-bold text-center text-[#0F172A]"
                                      title="Packs per box/sheet"
                                      aria-label={`Packs per box for ${target.productName}`}
                                    />
                                    <div className="hidden xl:flex items-center gap-1">
                                      {BOX_SIZE_PRESETS.slice(1, 4).map((p) => (
                                        <button
                                          key={p}
                                          type="button"
                                          onClick={() =>
                                            setDraftBoxSizes((prev) => ({
                                              ...prev,
                                              [target.targetKey]: String(p),
                                            }))
                                          }
                                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                            boxSizeStr === String(p)
                                              ? 'bg-[#ECFDF5] border-[#0C831F] text-[#0C831F]'
                                              : 'bg-white border-[#E2E8F0] text-slate-500'
                                          }`}
                                        >
                                          ×{p}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="p-3.5">
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min="0"
                                step={
                                  target.trackingMode === 'LOOSE_BULK'
                                    ? '0.01'
                                    : '1'
                                }
                                placeholder={isBox ? '2' : '5'}
                                value={qtyStr}
                                onChange={(e) =>
                                  setDraftQtys((prev) => ({
                                    ...prev,
                                    [target.targetKey]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAddRowToOrderList(target);
                                  }
                                }}
                                className="w-20 px-2.5 py-1.5 bg-white border border-[#E2E8F0] rounded-xl text-sm font-extrabold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0C831F]"
                              />
                              <span className="text-xs font-semibold text-[#64748B]">
                                {isBox ? 'boxes' : target.unit}
                              </span>
                              {isBox && validQty > 0 && (
                                <span className="text-[11px] font-extrabold text-[#0C831F]">
                                  = {convertedBase} {target.unit}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="p-3.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              disabled={isAddingThis}
                              onClick={() => handleAddRowToOrderList(target)}
                              className="px-3.5 py-1.5 bg-[#0C831F] hover:bg-[#076316] text-white rounded-xl text-xs font-extrabold shadow-2xs disabled:opacity-50"
                            >
                              {isAddingThis ? 'Adding...' : '+ Add'}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUB-VIEW B: CURRENT ORDER LIST */}
      {subTab === 'LIST' && (
        <div className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex bg-white border border-[#E2E8F0] rounded-full p-1">
                <button
                  type="button"
                  onClick={() => setStatusFilter('OPEN')}
                  className={`px-3.5 py-1 rounded-full text-xs font-extrabold transition-colors ${
                    statusFilter === 'OPEN'
                      ? 'bg-[#0F172A] text-white'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  Open &amp; Partial ({openOrderCount})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('COMPLETED')}
                  className={`px-3.5 py-1 rounded-full text-xs font-extrabold transition-colors ${
                    statusFilter === 'COMPLETED'
                      ? 'bg-[#0C831F] text-white'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  Completed ({completedOrderCount})
                </button>
              </div>

              <input
                type="text"
                placeholder="Search item, supplier, note..."
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
                className="w-full sm:w-64 px-3.5 py-2 bg-white border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#0C831F]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopyOrderList()}
                disabled={openOrderCount === 0}
                className="px-3.5 py-2 bg-white border border-[#E2E8F0] hover:bg-[#F8FAFC] text-[#0F172A] rounded-full text-xs font-extrabold disabled:opacity-40"
              >
                {copiedList
                  ? '✓ Copied Checklist'
                  : listDeptFilter === 'ALL'
                  ? '📋 Copy Grouped List'
                  : `📋 Copy ${DEPT_OPTIONS.find((d) => d.key === listDeptFilter)?.label}`}
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(whatsappChecklistText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className={`px-3.5 py-2 rounded-full text-xs font-extrabold border transition-colors ${
                  openOrderCount === 0
                    ? 'bg-slate-100 border-slate-200 text-slate-400 pointer-events-none'
                    : 'bg-[#ECFDF5] border-[#BBF7D0] text-[#0C831F] hover:bg-[#DCFCE7]'
                }`}
              >
                {listDeptFilter === 'ALL'
                  ? '💬 Share on WhatsApp'
                  : `💬 WhatsApp ${DEPT_OPTIONS.find((d) => d.key === listDeptFilter)?.label}`}
              </a>
              <button
                type="button"
                onClick={() => onSubTabChange('BUILDER')}
                className="px-4 py-2 bg-[#0C831F] hover:bg-[#076316] text-white rounded-full text-xs font-extrabold shadow-xs"
              >
                + Pick More Items
              </button>
            </div>
          </div>

          {/* Bucket Filter & Quick Per-Supplier WhatsApp Strip */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setListDeptFilter('ALL')}
                className={`px-3 py-1.5 rounded-full text-xs font-extrabold transition-colors ${
                  listDeptFilter === 'ALL'
                    ? 'bg-[#0F172A] text-white'
                    : 'bg-white border border-[#E2E8F0] text-[#475569] hover:bg-slate-50'
                }`}
              >
                All ({listDeptCounts.ALL})
              </button>
              {DEPT_OPTIONS.map((d) => (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setListDeptFilter(d.key)}
                  className={`px-3 py-1.5 rounded-full text-xs font-extrabold transition-colors ${
                    listDeptFilter === d.key
                      ? d.activeClass
                      : 'bg-white border border-[#E2E8F0] text-[#475569] hover:bg-slate-50'
                  }`}
                >
                  {d.icon} {d.label} ({listDeptCounts[d.key]})
                </button>
              ))}
            </div>

            {openOrderCount > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {DEPT_OPTIONS.filter((d) => openDeptCounts[d.key] > 0).map((d) => (
                  <a
                    key={d.key}
                    href={`https://wa.me/?text=${encodeURIComponent(
                      formatRestockOrderWhatsappText(
                        restockOrderItems,
                        targets,
                        d.key
                      )
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold ${d.activeClass} hover:opacity-90`}
                    title={`Send only ${d.label} items on WhatsApp`}
                  >
                    {d.icon} Send {d.label} ({openDeptCounts[d.key]})
                  </a>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                    <th className="p-3.5">Product • MRP • Weight</th>
                    <th className="p-3.5">Ordered</th>
                    <th className="p-3.5">Received</th>
                    <th className="p-3.5">Remaining</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] text-sm">
                  {filteredOrderItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-500">
                        {statusFilter === 'OPEN'
                          ? 'No pending items on your restock order list. Switch to "Pick Items to Order" above to add products.'
                          : 'No completed restock orders yet.'}
                      </td>
                    </tr>
                  ) : (
                    filteredOrderItems.map((item) => {
                      const rem = getRestockOrderRemainingUnits(item);
                      const progressPct =
                        item.orderedBaseQty > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (item.receivedBaseQty / item.orderedBaseQty) * 100
                              )
                            )
                          : 0;
                      const isOpen =
                        item.status === 'PENDING' || item.status === 'PARTIAL';
                      const matchingTarget =
                        targets.find((t) => t.targetKey === item.targetKey) ??
                        null;
                      const displayMrp =
                        item.mrp ??
                        matchingTarget?.mrpPerUnit ??
                        item.sellingPrice ??
                        matchingTarget?.sellingPricePerUnit ??
                        null;
                      const itemDept = resolveRestockItemDepartment(
                        item,
                        matchingTarget
                      );

                      return (
                        <tr
                          key={item.id}
                          className="hover:bg-[#F8FAFC] transition-colors"
                        >
                          <td className="p-3.5">
                            <div className="font-bold text-[#0F172A]">
                              {item.productName}
                            </div>
                            <div className="text-xs text-[#64748B] flex flex-wrap items-center gap-1.5 mt-1">
                              {displayMrp !== null && (
                                <>
                                  <span className="px-2 py-0.5 rounded-md bg-[#ECFDF5] border border-[#BBF7D0] font-extrabold text-[#0C831F]">
                                    MRP {formatPriceDecimal(displayMrp)}
                                    {item.trackingMode === 'LOOSE_BULK'
                                      ? `/${item.unit}`
                                      : ''}
                                  </span>
                                  <span className="text-slate-400 font-bold">-</span>
                                </>
                              )}
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 font-semibold text-slate-700">
                                {item.variantLabel}
                              </span>
                              {item.supplierName && (
                                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold text-[11px]">
                                  {item.supplierName}
                                </span>
                              )}
                              {item.notes && (
                                <span className="text-slate-500 italic">
                                  • {item.notes}
                                </span>
                              )}
                            </div>
                            <div className="mt-1.5 inline-flex bg-[#F1F5F9] rounded-lg p-0.5 gap-0.5">
                              {DEPT_OPTIONS.map((d) => (
                                <button
                                  key={d.key}
                                  type="button"
                                  disabled={updatingOrderItemId === item.id}
                                  onClick={() =>
                                    handleChangeOrderItemDepartment(item, d.key)
                                  }
                                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-extrabold transition-colors disabled:opacity-40 ${
                                    itemDept === d.key
                                      ? d.activeClass
                                      : 'text-[#64748B] hover:text-[#0F172A]'
                                  }`}
                                >
                                  {d.icon} {d.label}
                                </button>
                              ))}
                            </div>
                          </td>

                          <td className="p-3.5 font-semibold text-[#0F172A]">
                            {item.orderMode === 'BOX' && item.boxSize > 1 ? (
                              <div>
                                <span>
                                  {item.orderedUnits}{' '}
                                  {item.orderedUnits === 1 ? 'box' : 'boxes'} (×
                                  {item.boxSize})
                                </span>
                                <div className="text-xs text-[#64748B]">
                                  = {item.orderedBaseQty} {item.unit}
                                </div>
                              </div>
                            ) : (
                              <span>
                                {item.orderedBaseQty} {item.unit}
                              </span>
                            )}
                          </td>

                          <td className="p-3.5">
                            <div className="font-bold text-[#0F172A]">
                              {item.receivedBaseQty} {item.unit}
                            </div>
                            <div className="w-28 h-1.5 bg-slate-100 rounded-full overflow-hidden mt-1">
                              <div
                                className={`h-full rounded-full ${
                                  item.status === 'COMPLETED'
                                    ? 'bg-[#0C831F]'
                                    : item.status === 'PARTIAL'
                                    ? 'bg-[#F59E0B]'
                                    : 'bg-slate-300'
                                }`}
                                style={{ width: `${progressPct}%` }}
                              />
                            </div>
                            {item.totalPaidAmount > 0 && (
                              <div className="text-[11px] text-[#0C831F] font-semibold mt-0.5">
                                Paid: {formatPriceDecimal(item.totalPaidAmount)}
                              </div>
                            )}
                          </td>

                          <td className="p-3.5">
                            {rem.remainingBaseQty > 0 ? (
                              <div>
                                <span className="font-extrabold text-[#B45309]">
                                  {item.orderMode === 'BOX' && item.boxSize > 1
                                    ? `${rem.remainingUnits} ${
                                        rem.remainingUnits === 1 ? 'box' : 'boxes'
                                      }`
                                    : `${rem.remainingBaseQty} ${item.unit}`}
                                </span>
                                {item.orderMode === 'BOX' && item.boxSize > 1 && (
                                  <div className="text-xs text-[#64748B]">
                                    ({rem.remainingBaseQty} {item.unit})
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs font-bold text-[#0C831F]">
                                0 left
                              </span>
                            )}
                          </td>

                          <td className="p-3.5">
                            <span
                              className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                                item.status === 'COMPLETED'
                                  ? 'bg-[#DCFCE7] text-[#0C831F]'
                                  : item.status === 'PARTIAL'
                                  ? 'bg-[#FFF7ED] text-[#C2410C] border border-[#FED7AA]'
                                  : 'bg-[#FEF3C7] text-[#B45309]'
                              }`}
                            >
                              {item.status === 'COMPLETED'
                                ? '✓ Completed'
                                : item.status === 'PARTIAL'
                                ? 'Partial'
                                : 'Pending'}
                            </span>
                          </td>

                          <td className="p-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {isOpen && matchingTarget && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onReceiveOrderItem(item, matchingTarget)
                                  }
                                  className="px-3 py-1.5 bg-[#0C831F] hover:bg-[#076316] text-white rounded-lg text-xs font-extrabold transition-colors"
                                >
                                  Receive Stock
                                </button>
                              )}
                              {isOpen && (
                                <button
                                  type="button"
                                  disabled={updatingOrderItemId === item.id}
                                  onClick={() => handleMarkOrderCompleted(item)}
                                  className="px-2.5 py-1.5 bg-white border border-[#E2E8F0] hover:bg-[#F8FAFC] text-[#0F172A] rounded-lg text-xs font-bold disabled:opacity-40"
                                >
                                  Mark Done
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={updatingOrderItemId === item.id}
                                onClick={() => handleDeleteOrderItem(item)}
                                className="px-2.5 py-1.5 bg-white border border-red-200 hover:bg-red-50 text-red-600 rounded-lg text-xs font-bold disabled:opacity-40"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
