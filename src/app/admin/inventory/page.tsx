'use client';

import { useEffect, useMemo, useState } from 'react';
import { getProducts } from '@/lib/productService';
import { getOrders } from '@/lib/orderService';
import { getProductCostSummaries, getStockBatches, deleteStockBatch } from '@/lib/inventoryService';
import { getRestockOrderList } from '@/lib/restockListService';
import { isFirebaseConfigured } from '@/lib/firebase';
import { Order, Product, ProductCostSummary, RestockOrderItem, StockBatch } from '@/types';
import { formatPriceDecimal, groupProductsByName } from '@/lib/utils';
import {
  buildCrossDeviceTargetPrefs,
  buildSalesReport,
  computeTargetLiveStock,
  getInventoryTargetsFromGroups,
  InventoryTargetInfo,
  roundMoney,
  roundQty,
} from '@/lib/inventoryUtils';
import QuickRestockModal from '@/components/admin/QuickRestockModal';
import EditBatchModal from '@/components/admin/EditBatchModal';
import OrderListWorkspace, { OrderListSubTab } from '@/components/admin/OrderListWorkspace';

type InventoryTab = 'STOCK' | 'BATCHES' | 'REPORT' | 'ORDER_LIST';
type StockFilter = 'ALL' | 'TRACKED' | 'UNTRACKED' | 'LOOSE' | 'PACKAGED';
type DatePreset = 'TODAY' | '7D' | 'MONTH' | 'ALL' | 'CUSTOM';
type SortDir = 'asc' | 'desc';
type StockSortKey = 'name' | 'stock' | 'cost' | 'diff' | 'selling' | 'margin';
type BatchSortKey = 'date' | 'name' | 'qty' | 'cost' | 'diff' | 'total' | 'offline';
type ReportSortKey = 'name' | 'purchased' | 'cost' | 'online' | 'offline' | 'totalSold' | 'revenue' | 'profit';

function compareNullableNum(a: number | null | undefined, b: number | null | undefined, dir: SortDir): number {
  const aMissing = a === null || a === undefined || !Number.isFinite(a);
  const bMissing = b === null || b === undefined || !Number.isFinite(b);
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1; // Always push missing/untracked values to bottom
  if (bMissing) return -1;
  return dir === 'asc' ? a - b : b - a;
}

function SortArrows({ active, dir }: { active: boolean; dir: SortDir }) {
  if (!active) {
    return <span className="ml-1 text-[10px] text-slate-300">↕</span>;
  }
  return <span className="ml-1 text-[10px] text-[#0C831F]">{dir === 'asc' ? '▲' : '▼'}</span>;
}

function getCurrentMonthValue(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDateRangeFromPreset(
  preset: DatePreset,
  customStart: string,
  customEnd: string
): { startMs: number; endMs: number } {
  const now = new Date();
  if (preset === 'TODAY') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return { startMs: start.getTime(), endMs: end.getTime() };
  }
  if (preset === '7D') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    return { startMs: start.getTime(), endMs: end.getTime() };
  }
  if (preset === 'MONTH') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    return { startMs: start.getTime(), endMs: end.getTime() };
  }
  if (preset === 'CUSTOM') {
    const start = customStart ? new Date(`${customStart}T00:00:00`) : new Date(0);
    const end = customEnd ? new Date(`${customEnd}T23:59:59.999`) : new Date(8640000000000000);
    return {
      startMs: Number.isFinite(start.getTime()) ? start.getTime() : 0,
      endMs: Number.isFinite(end.getTime()) ? end.getTime() : 8640000000000000,
    };
  }
  return { startMs: 0, endMs: 8640000000000000 };
}

function csvEscape(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export default function AdminInventoryPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [batches, setBatches] = useState<StockBatch[]>([]);
  const [costSummaries, setCostSummaries] = useState<Map<string, ProductCostSummary>>(new Map());

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [firebaseConfigured, setFirebaseConfigured] = useState(true);

  const [activeTab, setActiveTab] = useState<InventoryTab>('STOCK');

  // Stock Tab Filters & Sort
  const [stockSearch, setStockSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('ALL');
  const [stockSortKey, setStockSortKey] = useState<StockSortKey>('name');
  const [stockSortDir, setStockSortDir] = useState<SortDir>('asc');

  // Batch History Tab Filters & Sort
  const [batchPreset, setBatchPreset] = useState<DatePreset>('ALL');
  const [batchCustomStart, setBatchCustomStart] = useState(getTodayDateString());
  const [batchCustomEnd, setBatchCustomEnd] = useState(getTodayDateString());
  const [batchSearch, setBatchSearch] = useState('');
  const [selectedBatchTargetKey, setSelectedBatchTargetKey] = useState<string | null>(null);
  const [batchSortKey, setBatchSortKey] = useState<BatchSortKey>('date');
  const [batchSortDir, setBatchSortDir] = useState<SortDir>('desc');

  // Sales Report Tab Filters & Sort
  const [reportMode, setReportMode] = useState<'MONTH' | 'TODAY' | '7D' | 'CUSTOM'>('MONTH');
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthValue());
  const [reportCustomStart, setReportCustomStart] = useState(getTodayDateString());
  const [reportCustomEnd, setReportCustomEnd] = useState(getTodayDateString());
  const [reportSearch, setReportSearch] = useState('');
  const [reportSortKey, setReportSortKey] = useState<ReportSortKey>('totalSold');
  const [reportSortDir, setReportSortDir] = useState<SortDir>('desc');

  // Quick Restock, Order List & Edit Batch Modal State
  const [restockOrderItems, setRestockOrderItems] = useState<RestockOrderItem[]>([]);
  const [orderListError, setOrderListError] = useState<string | null>(null);
  const [orderListSubTab, setOrderListSubTab] = useState<OrderListSubTab>('BUILDER');
  const [receivingOrderItem, setReceivingOrderItem] = useState<RestockOrderItem | null>(null);

  const [restockModalOpen, setRestockModalOpen] = useState(false);
  const [modalInitialTarget, setModalInitialTarget] = useState<InventoryTargetInfo | null>(null);
  const [editingBatch, setEditingBatch] = useState<StockBatch | null>(null);
  const [deletingBatchId, setDeletingBatchId] = useState<string | null>(null);

  const handleDeleteBatch = async (batch: StockBatch) => {
    if (!confirm(`Delete this ${batch.entryType} entry for ${batch.productName} (${batch.variantLabel})? Cost comparisons and shelf stock will recalculate automatically.`)) {
      return;
    }
    try {
      setDeletingBatchId(batch.id);
      const currentProductsMap = new Map(products.map((p) => [p.id, p]));
      await deleteStockBatch(batch, orders, currentProductsMap);
      await loadAllData();
    } catch (err: unknown) {
      console.error('Failed to delete batch:', err);
      alert(err instanceof Error ? err.message : 'Failed to delete entry.');
    } finally {
      setDeletingBatchId(null);
    }
  };

  const fetchInventorySnapshot = async () => {
    if (!isFirebaseConfigured()) {
      return { configured: false as const };
    }
    const [fetchedProducts, fetchedOrders, fetchedBatches, fetchedSummaries] = await Promise.all([
      getProducts(),
      getOrders(),
      getStockBatches(),
      getProductCostSummaries(),
    ]);
    let fetchedOrderItems: RestockOrderItem[] = [];
    let fetchedOrderError: string | null = null;
    try {
      fetchedOrderItems = await getRestockOrderList();
    } catch (err: unknown) {
      console.warn('Could not load restock_lists:', err);
      fetchedOrderError =
        'Could not load Order List (restock_lists). Add read/write permission for `restock_lists` in Firebase Firestore Rules.';
    }
    return {
      configured: true as const,
      fetchedProducts,
      fetchedOrders,
      fetchedBatches,
      fetchedSummaries,
      fetchedOrderItems,
      fetchedOrderError,
    };
  };

  const loadAllData = async () => {
    try {
      setIsLoading(true);
      setError(null);
      const res = await fetchInventorySnapshot();
      if (!res.configured) {
        setFirebaseConfigured(false);
        return;
      }
      setProducts(res.fetchedProducts);
      setOrders(res.fetchedOrders);
      setBatches(res.fetchedBatches);
      setCostSummaries(res.fetchedSummaries);
      setRestockOrderItems(res.fetchedOrderItems);
      setOrderListError(res.fetchedOrderError);
    } catch (err) {
      console.error('Failed to load inventory data:', err);
      setError('Could not load inventory data. Check Firestore permissions and try again.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetchInventorySnapshot();
        if (cancelled) return;
        if (!res.configured) {
          setFirebaseConfigured(false);
          return;
        }
        setProducts(res.fetchedProducts);
        setOrders(res.fetchedOrders);
        setBatches(res.fetchedBatches);
        setCostSummaries(res.fetchedSummaries);
        setRestockOrderItems(res.fetchedOrderItems);
        setOrderListError(res.fetchedOrderError);
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to load inventory data:', err);
        setError('Could not load inventory data. Check Firestore permissions and try again.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const productsById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const groups = useMemo(() => groupProductsByName(products), [products]);
  const targets = useMemo(() => getInventoryTargetsFromGroups(groups), [groups]);

  const openOrderCount = useMemo(
    () => restockOrderItems.filter((i) => i.status === 'PENDING' || i.status === 'PARTIAL').length,
    [restockOrderItems]
  );

  const savedTargetPrefs = useMemo(
    () => buildCrossDeviceTargetPrefs(restockOrderItems, batches),
    [restockOrderItems, batches]
  );

  const stockRows = useMemo(() => {
    return targets.map((target) => {
      const live = computeTargetLiveStock(target, batches, orders, productsById);
      const summary = costSummaries.get(target.targetKey);
      const latestCost = summary?.latestCostPrice ?? null;
      const sellingPrice = target.sellingPricePerUnit;
      const marginAmount =
        latestCost !== null && sellingPrice !== null ? roundMoney(sellingPrice - latestCost) : null;
      const marginPercent =
        marginAmount !== null && sellingPrice && sellingPrice > 0
          ? roundMoney((marginAmount / sellingPrice) * 100)
          : null;

      return {
        target,
        live,
        summary,
        latestCost,
        marginAmount,
        marginPercent,
      };
    });
  }, [targets, batches, orders, productsById, costSummaries]);

  const toggleStockSort = (key: StockSortKey) => {
    if (stockSortKey === key) {
      setStockSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setStockSortKey(key);
      setStockSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  const toggleBatchSort = (key: BatchSortKey) => {
    if (batchSortKey === key) {
      setBatchSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setBatchSortKey(key);
      setBatchSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  const toggleReportSort = (key: ReportSortKey) => {
    if (reportSortKey === key) {
      setReportSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setReportSortKey(key);
      setReportSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  const filteredStockRows = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    const list = stockRows.filter((row) => {
      if (q) {
        const matches =
          row.target.productName.toLowerCase().includes(q) ||
          row.target.variantLabel.toLowerCase().includes(q);
        if (!matches) return false;
      }
      if (stockFilter === 'TRACKED' && !row.live.isTracked) return false;
      if (stockFilter === 'UNTRACKED' && row.live.isTracked) return false;
      if (stockFilter === 'LOOSE' && row.target.trackingMode !== 'LOOSE_BULK') return false;
      if (stockFilter === 'PACKAGED' && row.target.trackingMode !== 'PACKAGED_VARIANT') return false;
      return true;
    });

    const sorted = [...list].sort((a, b) => {
      let cmp = 0;
      if (stockSortKey === 'name') {
        cmp = a.target.productName.localeCompare(b.target.productName);
        if (cmp === 0) cmp = a.target.variantLabel.localeCompare(b.target.variantLabel);
        return stockSortDir === 'asc' ? cmp : -cmp;
      }
      if (stockSortKey === 'stock') {
        cmp = compareNullableNum(
          a.live.isTracked ? a.live.expectedOnShelf : null,
          b.live.isTracked ? b.live.expectedOnShelf : null,
          stockSortDir
        );
      } else if (stockSortKey === 'cost') {
        cmp = compareNullableNum(a.latestCost, b.latestCost, stockSortDir);
      } else if (stockSortKey === 'diff') {
        cmp = compareNullableNum(a.summary?.costChangeAmount, b.summary?.costChangeAmount, stockSortDir);
      } else if (stockSortKey === 'selling') {
        cmp = compareNullableNum(a.target.sellingPricePerUnit, b.target.sellingPricePerUnit, stockSortDir);
      } else if (stockSortKey === 'margin') {
        cmp = compareNullableNum(a.marginPercent, b.marginPercent, stockSortDir);
      }
      return cmp !== 0 ? cmp : a.target.productName.localeCompare(b.target.productName);
    });

    return sorted;
  }, [stockRows, stockSearch, stockFilter, stockSortKey, stockSortDir]);

  // Batch Comparison Tab Data
  const filteredBatches = useMemo(() => {
    const { startMs, endMs } = getDateRangeFromPreset(batchPreset, batchCustomStart, batchCustomEnd);
    const q = batchSearch.trim().toLowerCase();

    const list = batches.filter((b) => {
      if (selectedBatchTargetKey && b.targetKey !== selectedBatchTargetKey) return false;
      const ms = new Date(b.createdAt).getTime();
      if (!Number.isFinite(ms) || ms < startMs || ms > endMs) return false;
      if (q) {
        const match =
          b.productName.toLowerCase().includes(q) ||
          b.variantLabel.toLowerCase().includes(q) ||
          (b.supplierName || '').toLowerCase().includes(q) ||
          (b.notes || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (batchSortKey === 'date') {
        const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        return batchSortDir === 'asc' ? diff : -diff;
      }
      if (batchSortKey === 'name') {
        const cmp = a.productName.localeCompare(b.productName);
        return batchSortDir === 'asc' ? cmp : -cmp;
      }
      if (batchSortKey === 'qty') {
        return compareNullableNum(a.quantityAdded, b.quantityAdded, batchSortDir);
      }
      if (batchSortKey === 'cost') {
        return compareNullableNum(a.costPrice, b.costPrice, batchSortDir);
      }
      if (batchSortKey === 'diff') {
        return compareNullableNum(a.costChangeAmount, b.costChangeAmount, batchSortDir);
      }
      if (batchSortKey === 'total') {
        return compareNullableNum(a.totalCost, b.totalCost, batchSortDir);
      }
      return compareNullableNum(a.impliedOfflineSold, b.impliedOfflineSold, batchSortDir);
    });
  }, [batches, batchPreset, batchCustomStart, batchCustomEnd, batchSearch, selectedBatchTargetKey, batchSortKey, batchSortDir]);

  const batchComparisonStats = useMemo(() => {
    const purchaseBatches = filteredBatches.filter(
      (b) => (b.entryType === 'RESTOCK' || b.entryType === 'OPENING_STOCK') && b.costPrice !== null
    );
    if (purchaseBatches.length === 0) return null;

    const costs = purchaseBatches.map((b) => b.costPrice as number);
    const totalQty = purchaseBatches.reduce((sum, b) => roundQty(sum + b.quantityAdded), 0);
    const totalSpend = purchaseBatches.reduce((sum, b) => roundMoney(sum + b.totalCost), 0);

    return {
      count: purchaseBatches.length,
      minCost: Math.min(...costs),
      maxCost: Math.max(...costs),
      avgCost: totalQty > 0 ? roundMoney(totalSpend / totalQty) : 0,
      latestCost: purchaseBatches[0].costPrice as number,
      totalQty,
      totalSpend,
      unit: purchaseBatches[0].unit,
    };
  }, [filteredBatches]);

  // Sales Report Tab Data
  const reportRange = useMemo(() => {
    if (reportMode === 'MONTH') {
      const [yStr, mStr] = selectedMonth.split('-');
      const y = parseInt(yStr, 10);
      const m = parseInt(mStr, 10) - 1;
      const start = new Date(y, m, 1, 0, 0, 0, 0);
      const end = new Date(y, m + 1, 0, 23, 59, 59, 999);
      return { startMs: start.getTime(), endMs: end.getTime() };
    }
    if (reportMode === 'TODAY') {
      return getDateRangeFromPreset('TODAY', '', '');
    }
    if (reportMode === '7D') {
      return getDateRangeFromPreset('7D', '', '');
    }
    return getDateRangeFromPreset('CUSTOM', reportCustomStart, reportCustomEnd);
  }, [reportMode, selectedMonth, reportCustomStart, reportCustomEnd]);

  const reportRows = useMemo(() => {
    const all = buildSalesReport({
      startMs: reportRange.startMs,
      endMs: reportRange.endMs,
      targets,
      batches,
      orders,
      productsById,
      costSummaries,
    });
    const q = reportSearch.trim().toLowerCase();
    const filtered = !q
      ? all
      : all.filter(
          (r) =>
            r.productName.toLowerCase().includes(q) ||
            r.variantLabel.toLowerCase().includes(q)
        );

    return [...filtered].sort((a, b) => {
      if (reportSortKey === 'name') {
        const cmp = a.productName.localeCompare(b.productName);
        return reportSortDir === 'asc' ? cmp : -cmp;
      }
      if (reportSortKey === 'purchased') return compareNullableNum(a.purchasedSpend, b.purchasedSpend, reportSortDir);
      if (reportSortKey === 'cost') return compareNullableNum(a.avgCostPrice ?? a.latestCostPrice, b.avgCostPrice ?? b.latestCostPrice, reportSortDir);
      if (reportSortKey === 'online') return compareNullableNum(a.onlineSoldQty, b.onlineSoldQty, reportSortDir);
      if (reportSortKey === 'offline') return compareNullableNum(a.offlineSoldQty, b.offlineSoldQty, reportSortDir);
      if (reportSortKey === 'totalSold') return compareNullableNum(a.totalSoldQty, b.totalSoldQty, reportSortDir);
      if (reportSortKey === 'revenue') return compareNullableNum(a.estTotalRevenue, b.estTotalRevenue, reportSortDir);
      return compareNullableNum(a.estGrossProfit, b.estGrossProfit, reportSortDir);
    });
  }, [reportRange, targets, batches, orders, productsById, costSummaries, reportSearch, reportSortKey, reportSortDir]);

  const reportTotals = useMemo(() => {
    return reportRows.reduce(
      (acc, r) => ({
        purchasedSpend: roundMoney(acc.purchasedSpend + r.purchasedSpend),
        onlineRevenue: roundMoney(acc.onlineRevenue + r.onlineRevenue),
        estTotalRevenue: roundMoney(acc.estTotalRevenue + r.estTotalRevenue),
        estGrossProfit:
          r.estGrossProfit !== null
            ? roundMoney((acc.estGrossProfit ?? 0) + r.estGrossProfit)
            : acc.estGrossProfit,
      }),
      {
        purchasedSpend: 0,
        onlineRevenue: 0,
        estTotalRevenue: 0,
        estGrossProfit: null as number | null,
      }
    );
  }, [reportRows]);

  // Top KPIs
  const kpis = useMemo(() => {
    const trackedRows = stockRows.filter((r) => r.live.isTracked);
    const trackedCount = trackedRows.length;
    const shelfValueAtCost = trackedRows.reduce((sum, r) => {
      if (r.latestCost === null || r.live.expectedOnShelf <= 0) return sum;
      return roundMoney(sum + r.live.expectedOnShelf * r.latestCost);
    }, 0);

    const { startMs: todayStart, endMs: todayEnd } = getDateRangeFromPreset('TODAY', '', '');
    const todayRestocks = batches.filter((b) => {
      const ms = new Date(b.createdAt).getTime();
      return (
        ms >= todayStart &&
        ms <= todayEnd &&
        (b.entryType === 'RESTOCK' || b.entryType === 'OPENING_STOCK')
      );
    });
    const todaySpend = todayRestocks.reduce((s, b) => roundMoney(s + b.totalCost), 0);
    const priceUpAlerts = stockRows.filter(
      (r) => r.summary?.costChangeAmount !== null && (r.summary?.costChangeAmount ?? 0) > 0
    ).length;

    return {
      trackedCount,
      totalTargets: stockRows.length,
      shelfValueAtCost,
      todayRestockCount: todayRestocks.length,
      todaySpend,
      priceUpAlerts,
    };
  }, [stockRows, batches]);

  const handleExportCsv = () => {
    const headers = [
      'Product',
      'Variant / Mode',
      'Unit',
      'Purchased Qty',
      'Purchase Spend (INR)',
      'Avg Cost (INR)',
      'Latest Cost (INR)',
      'Online Sold',
      'Online Revenue (INR)',
      'Offline Sold',
      'Damaged',
      'Total Sold',
      'Est Total Revenue (INR)',
      'Est Gross Profit (INR)',
    ];

    const lines = [
      headers.join(','),
      ...reportRows.map((r) =>
        [
          csvEscape(r.productName),
          csvEscape(r.variantLabel),
          csvEscape(r.unit),
          csvEscape(r.purchasedQty),
          csvEscape(r.purchasedSpend),
          csvEscape(r.avgCostPrice),
          csvEscape(r.latestCostPrice),
          csvEscape(r.onlineSoldQty),
          csvEscape(r.onlineRevenue),
          csvEscape(r.offlineSoldQty),
          csvEscape(r.damagedQty),
          csvEscape(r.totalSoldQty),
          csvEscape(r.estTotalRevenue),
          csvEscape(r.estGrossProfit),
        ].join(',')
      ),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const label = reportMode === 'MONTH' ? selectedMonth : reportMode.toLowerCase();
    link.setAttribute('download', `pavan_sai_sales_report_${label}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (!firebaseConfigured) {
    return (
      <div className="bg-amber-50 border border-amber-200 p-6 rounded-2xl text-amber-900 text-center">
        <div className="text-3xl mb-2">⚠️</div>
        <h2 className="text-lg font-bold">Firebase Not Configured</h2>
        <p className="mt-1 text-sm">Configure Firebase credentials in .env.local to use Inventory & Sales.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F172A]">Inventory &amp; Sales</h1>
          <p className="text-[#64748B] text-sm mt-1">
            Track restock costs anytime, compare batches, and view online + offline sales
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={loadAllData}
            disabled={isLoading}
            className="px-4 py-2 bg-white border border-[#E2E8F0] text-sm font-bold text-[#0F172A] rounded-full hover:bg-[#F8FAFC] shadow-2xs disabled:opacity-50"
          >
            {isLoading ? 'Refreshing...' : 'Refresh'}
          </button>
          <button
            type="button"
            onClick={() => {
              setOrderListSubTab('BUILDER');
              setActiveTab('ORDER_LIST');
            }}
            className="px-4 py-2 bg-[#FFFBEB] border border-[#FCD34D] hover:bg-[#FEF3C7] text-[#B45309] text-sm font-extrabold rounded-full shadow-2xs flex items-center gap-1.5"
          >
            <span>📋</span>
            <span>Build Order List</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setReceivingOrderItem(null);
              setModalInitialTarget(null);
              setRestockModalOpen(true);
            }}
            className="px-4 py-2 bg-[#0C831F] hover:bg-[#076316] text-white text-sm font-extrabold rounded-full shadow-xs flex items-center gap-1.5"
          >
            <span>+</span>
            <span>Add / Restock Stock</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 p-4 rounded-xl text-sm text-red-800 font-medium">
          {error}
        </div>
      )}

      {/* KPI Strip (Stitch Hybrid Admin Cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold text-[#64748B]">Tracked Items</div>
            <span className="w-7 h-7 rounded-lg bg-[#F1F5F9] text-[#475569] flex items-center justify-center text-xs">📦</span>
          </div>
          <div className="text-2xl font-black text-[#0F172A] mt-1.5">
            {kpis.trackedCount} <span className="text-sm font-semibold text-slate-400">/ {kpis.totalTargets}</span>
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">
            Shelf Value: <strong className="text-[#0F172A]">{formatPriceDecimal(kpis.shelfValueAtCost)}</strong>
          </div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold text-[#64748B]">Today&apos;s Restocks</div>
            <span className="w-7 h-7 rounded-lg bg-[#FFF7ED] text-[#EA580C] flex items-center justify-center text-xs">🚚</span>
          </div>
          <div className="text-2xl font-black text-[#0F172A] mt-1.5">
            {kpis.todayRestockCount}{' '}
            <span className="text-xs font-bold text-[#64748B]">({formatPriceDecimal(kpis.todaySpend)})</span>
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">Stock purchase spend today</div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold text-[#64748B]">Sales Revenue (Report)</div>
            <span className="px-2 py-0.5 rounded-full bg-[#DCFCE7] text-[#0C831F] text-[10px] font-extrabold">Live</span>
          </div>
          <div className="text-2xl font-black text-[#0C831F] mt-1.5">
            {formatPriceDecimal(reportTotals.estTotalRevenue)}
          </div>
          <div className="text-[11px] text-[#64748B] mt-1">
            Online {formatPriceDecimal(reportTotals.onlineRevenue)} + Offline {formatPriceDecimal(roundMoney(reportTotals.estTotalRevenue - reportTotals.onlineRevenue))}
          </div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-2xl p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold text-[#64748B]">Supplier Price Hikes</div>
            <span className="w-7 h-7 rounded-lg bg-[#F1F5F9] text-[#EA580C] flex items-center justify-center text-xs">🧾</span>
          </div>
          <div className="text-2xl font-black text-[#EA580C] mt-1.5">{kpis.priceUpAlerts}</div>
          <div className="text-[11px] text-[#64748B] mt-1">Items whose latest cost went up</div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-5 border-b border-[#E2E8F0]">
        {(
          [
            { key: 'STOCK', label: 'Stock & Quick Restock' },
            { key: 'ORDER_LIST', label: '📋 Order List', badge: openOrderCount },
            { key: 'BATCHES', label: 'Batch & Price Comparison' },
            { key: 'REPORT', label: 'Monthly & Custom Sales' },
          ] as { key: InventoryTab; label: string; badge?: number }[]
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`pb-3 text-sm font-extrabold transition-colors border-b-2 inline-flex items-center gap-2 ${
              activeTab === tab.key
                ? 'border-[#0C831F] text-[#0F172A]'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <span>{tab.label}</span>
            {typeof tab.badge === 'number' && tab.badge > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-black bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]">
                {tab.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* TAB 1: STOCK & QUICK RESTOCK */}
      {activeTab === 'STOCK' && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <input
              type="text"
              placeholder="Search products or weights..."
              value={stockSearch}
              onChange={(e) => setStockSearch(e.target.value)}
              className="w-full md:max-w-sm px-3.5 py-2 bg-white border border-[#E2E8F0] rounded-xl text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0C831F]"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'ALL', label: 'All' },
                  { key: 'TRACKED', label: 'Tracked' },
                  { key: 'UNTRACKED', label: 'Not Tracked Yet' },
                  { key: 'PACKAGED', label: 'Packaged' },
                  { key: 'LOOSE', label: 'Loose (kg/L)' },
                ] as { key: StockFilter; label: string }[]
              ).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setStockFilter(f.key)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${
                    stockFilter === f.key
                      ? 'bg-[#0C831F] text-white'
                      : 'bg-white border border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
              <select
                aria-label="Sort stock rows"
                value={`${stockSortKey}:${stockSortDir}`}
                onChange={(e) => {
                  const [k, d] = e.target.value.split(':') as [StockSortKey, SortDir];
                  setStockSortKey(k);
                  setStockSortDir(d);
                }}
                className="px-3 py-1.5 bg-white border border-[#E2E8F0] rounded-full text-xs font-bold text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0C831F]"
              >
                <option value="name:asc">Sort: Name (A–Z)</option>
                <option value="name:desc">Sort: Name (Z–A)</option>
                <option value="stock:asc">Sort: Stock (Low → High)</option>
                <option value="stock:desc">Sort: Stock (High → Low)</option>
                <option value="cost:desc">Sort: Cost (High → Low)</option>
                <option value="cost:asc">Sort: Cost (Low → High)</option>
                <option value="margin:desc">Sort: Margin % (High → Low)</option>
                <option value="margin:asc">Sort: Margin % (Low → High)</option>
              </select>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="p-3.5 font-bold text-xs uppercase tracking-wider">
                      <button type="button" onClick={() => toggleStockSort('name')} className="inline-flex items-center hover:text-[#0F172A]">
                        Product <SortArrows active={stockSortKey === 'name'} dir={stockSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-bold text-xs uppercase tracking-wider">
                      <button type="button" onClick={() => toggleStockSort('stock')} className="inline-flex items-center hover:text-[#0F172A]">
                        Live Shelf Stock <SortArrows active={stockSortKey === 'stock'} dir={stockSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-bold text-xs uppercase tracking-wider text-right">
                      <button type="button" onClick={() => toggleStockSort('cost')} className="inline-flex items-center hover:text-[#0F172A]">
                        Latest Cost <SortArrows active={stockSortKey === 'cost'} dir={stockSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-bold text-xs uppercase tracking-wider text-right">
                      <button type="button" onClick={() => toggleStockSort('diff')} className="inline-flex items-center hover:text-[#0F172A]">
                        vs. Previous <SortArrows active={stockSortKey === 'diff'} dir={stockSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-bold text-xs uppercase tracking-wider text-right">
                      <button type="button" onClick={() => toggleStockSort('margin')} className="inline-flex items-center hover:text-[#0F172A]">
                        Selling / Margin <SortArrows active={stockSortKey === 'margin'} dir={stockSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-bold text-xs uppercase tracking-wider text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {isLoading ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-[#64748B]">
                        Loading inventory...
                      </td>
                    </tr>
                  ) : filteredStockRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-[#64748B]">
                        No matching items found.
                      </td>
                    </tr>
                  ) : (
                    filteredStockRows.map(({ target, live, summary, latestCost, marginAmount, marginPercent }) => (
                      <tr key={target.targetKey} className="hover:bg-[#F8FAFC]">
                        <td className="p-3.5">
                          <div className="font-bold text-[#0F172A]">{target.productName}</div>
                          <div className="text-xs text-[#64748B] flex items-center gap-1.5 mt-0.5">
                            <span className="px-1.5 py-0.5 bg-[#F1F5F9] rounded font-semibold text-[#475569]">
                              {target.variantLabel}
                            </span>
                            {target.trackingMode === 'LOOSE_BULK' && (
                              <span className="px-1.5 py-0.5 bg-[#FFF7ED] text-[#C2410C] rounded font-semibold">
                                Loose Bulk ({target.unit})
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="p-3.5">
                          {live.isTracked ? (
                            <div>
                              <span
                                className={`font-black ${
                                  live.expectedOnShelf <= 0 ? 'text-[#EA580C]' : 'text-[#0C831F]'
                                }`}
                              >
                                {live.expectedOnShelf} {target.unit}
                              </span>
                              <div className="text-[11px] text-[#64748B]">
                                {live.onlineSoldSinceLastBatch > 0
                                  ? `${live.onlineSoldSinceLastBatch} ${target.unit} sold online since restock`
                                  : 'No online sales since restock'}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs font-semibold text-slate-400">Not tracked yet</span>
                          )}
                        </td>

                        <td className="p-3.5 text-right font-bold text-[#0F172A]">
                          {latestCost !== null ? (
                            <>
                              {formatPriceDecimal(latestCost)}
                              <span className="text-xs text-[#64748B] font-normal">/{target.unit}</span>
                            </>
                          ) : (
                            <span className="text-xs text-slate-400 font-normal">—</span>
                          )}
                        </td>

                        <td className="p-3.5 text-right">
                          {summary?.costChangeAmount !== null && summary?.costChangeAmount !== undefined ? (
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-xs font-bold ${
                                summary.costChangeAmount > 0
                                  ? 'bg-red-50 text-red-700'
                                  : summary.costChangeAmount < 0
                                  ? 'bg-[#DCFCE7] text-[#0C831F]'
                                  : 'bg-[#F1F5F9] text-[#475569]'
                              }`}
                            >
                              {summary.costChangeAmount > 0 ? '▲ +' : summary.costChangeAmount < 0 ? '▼ ' : ''}
                              {formatPriceDecimal(summary.costChangeAmount)}
                              {summary.costChangePercent !== null ? ` (${summary.costChangePercent}%)` : ''}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>

                        <td className="p-3.5 text-right">
                          {target.sellingPricePerUnit !== null ? (
                            <div>
                              <div className="font-bold text-[#0F172A]">
                                {formatPriceDecimal(target.sellingPricePerUnit)}
                                <span className="text-xs text-[#64748B] font-normal">/{target.unit}</span>
                              </div>
                              {marginAmount !== null && (
                                <div
                                  className={`text-[11px] font-bold inline-flex px-2 py-0.5 rounded-full mt-0.5 ${
                                    marginAmount < 0
                                      ? 'bg-red-50 text-red-600'
                                      : marginPercent !== null && marginPercent < 5
                                      ? 'bg-[#FFF7ED] text-[#C2410C]'
                                      : 'bg-[#DCFCE7] text-[#0C831F]'
                                  }`}
                                >
                                  Margin: {formatPriceDecimal(marginAmount)} ({marginPercent}%)
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>

                        <td className="p-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setReceivingOrderItem(null);
                                setModalInitialTarget(target);
                                setRestockModalOpen(true);
                              }}
                              className="px-3 py-1.5 bg-white border border-[#0C831F] text-[#0C831F] hover:bg-[#ECFDF5] rounded-lg text-xs font-extrabold transition-colors"
                            >
                              + Restock
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedBatchTargetKey(target.targetKey);
                                setBatchSearch('');
                                setActiveTab('BATCHES');
                              }}
                              className="px-2.5 py-1.5 bg-white border border-[#E2E8F0] hover:bg-[#F8FAFC] text-[#0F172A] rounded-lg text-xs font-bold"
                            >
                              History
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BATCH & PRICE COMPARISON */}
      {activeTab === 'BATCHES' && (
        <div className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                placeholder="Filter by product, supplier, or note..."
                value={batchSearch}
                onChange={(e) => setBatchSearch(e.target.value)}
                className="w-full sm:w-64 px-3.5 py-2 bg-white border border-stone-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#F98866]"
              />
              {selectedBatchTargetKey && (
                <button
                  type="button"
                  onClick={() => setSelectedBatchTargetKey(null)}
                  className="px-3 py-2 bg-orange-100 text-[#c24b27] rounded-xl text-xs font-bold flex items-center gap-1"
                >
                  <span>Filtered to 1 Product</span>
                  <span>✕</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'TODAY', label: 'Today' },
                  { key: '7D', label: '7 Days' },
                  { key: 'MONTH', label: 'This Month' },
                  { key: 'ALL', label: 'All Time' },
                  { key: 'CUSTOM', label: 'Custom' },
                ] as { key: DatePreset; label: string }[]
              ).map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setBatchPreset(p.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                    batchPreset === p.key
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-stone-200 text-slate-600 hover:bg-stone-50'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {batchPreset === 'CUSTOM' && (
            <div className="flex flex-wrap items-center gap-3 bg-white p-3 rounded-xl border border-stone-200 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-600">From:</span>
                <input
                  type="date"
                  value={batchCustomStart}
                  onChange={(e) => setBatchCustomStart(e.target.value)}
                  className="border border-stone-300 rounded-lg px-2 py-1"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-600">To:</span>
                <input
                  type="date"
                  value={batchCustomEnd}
                  onChange={(e) => setBatchCustomEnd(e.target.value)}
                  className="border border-stone-300 rounded-lg px-2 py-1"
                />
              </div>
            </div>
          )}

          {batchComparisonStats && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-orange-50/70 border border-orange-200 rounded-2xl p-4 text-xs">
              <div>
                <div className="text-slate-500 font-bold">Batches</div>
                <div className="text-base font-black text-slate-900">{batchComparisonStats.count}</div>
              </div>
              <div>
                <div className="text-slate-500 font-bold">Total Bought</div>
                <div className="text-base font-black text-slate-900">
                  {batchComparisonStats.totalQty} ({formatPriceDecimal(batchComparisonStats.totalSpend)})
                </div>
              </div>
              <div>
                <div className="text-slate-500 font-bold">Lowest Cost</div>
                <div className="text-base font-black text-emerald-700">
                  {formatPriceDecimal(batchComparisonStats.minCost)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 font-bold">Highest Cost</div>
                <div className="text-base font-black text-red-700">
                  {formatPriceDecimal(batchComparisonStats.maxCost)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 font-bold">Weighted Avg Cost</div>
                <div className="text-base font-black text-slate-900">
                  {formatPriceDecimal(batchComparisonStats.avgCost)}
                </div>
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-stone-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead className="bg-stone-50 text-slate-500 border-b border-stone-200">
                  <tr>
                    <th className="p-3.5 font-semibold">
                      <button type="button" onClick={() => toggleBatchSort('date')} className="inline-flex items-center hover:text-slate-900">
                        Date &amp; Time <SortArrows active={batchSortKey === 'date'} dir={batchSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-semibold">
                      <button type="button" onClick={() => toggleBatchSort('name')} className="inline-flex items-center hover:text-slate-900">
                        Product <SortArrows active={batchSortKey === 'name'} dir={batchSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-semibold">Type</th>
                    <th className="p-3.5 font-semibold text-right">
                      <button type="button" onClick={() => toggleBatchSort('qty')} className="inline-flex items-center hover:text-slate-900">
                        Qty <SortArrows active={batchSortKey === 'qty'} dir={batchSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-semibold text-right">
                      <button type="button" onClick={() => toggleBatchSort('cost')} className="inline-flex items-center hover:text-slate-900">
                        Cost / Unit <SortArrows active={batchSortKey === 'cost'} dir={batchSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-semibold text-right">
                      <button type="button" onClick={() => toggleBatchSort('diff')} className="inline-flex items-center hover:text-slate-900">
                        Price Diff vs Prev <SortArrows active={batchSortKey === 'diff'} dir={batchSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-semibold text-right">
                      <button type="button" onClick={() => toggleBatchSort('total')} className="inline-flex items-center hover:text-slate-900">
                        Total Paid <SortArrows active={batchSortKey === 'total'} dir={batchSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-semibold text-right">
                      <button type="button" onClick={() => toggleBatchSort('offline')} className="inline-flex items-center hover:text-slate-900">
                        Offline Sold → Shelf After <SortArrows active={batchSortKey === 'offline'} dir={batchSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-semibold">Supplier / Note</th>
                    <th className="p-3.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {filteredBatches.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-8 text-center text-slate-500">
                        No stock batches recorded for this filter yet.
                      </td>
                    </tr>
                  ) : (
                    filteredBatches.map((b) => (
                      <tr key={b.id} className="hover:bg-stone-50/70">
                        <td className="p-3.5 text-xs text-slate-600">
                          {new Date(b.createdAt).toLocaleString()}
                        </td>
                        <td className="p-3.5">
                          <div className="font-bold text-slate-900">{b.productName}</div>
                          <div className="text-xs text-slate-500">{b.variantLabel}</div>
                        </td>
                        <td className="p-3.5">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold ${
                              b.entryType === 'RESTOCK' || b.entryType === 'OPENING_STOCK'
                                ? 'bg-emerald-50 text-emerald-800'
                                : b.entryType === 'DAMAGE'
                                ? 'bg-red-50 text-red-700'
                                : 'bg-indigo-50 text-indigo-700'
                            }`}
                          >
                            {b.entryType}
                          </span>
                        </td>
                        <td className="p-3.5 text-right font-bold">
                          {b.quantityAdded > 0 ? `+${b.quantityAdded}` : b.quantityAdded} {b.unit}
                        </td>
                        <td className="p-3.5 text-right font-bold text-slate-900">
                          {b.costPrice !== null ? `${formatPriceDecimal(b.costPrice)}/${b.unit}` : '—'}
                        </td>
                        <td className="p-3.5 text-right">
                          {b.costChangeAmount !== null && b.previousCostPrice !== null ? (
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-xs font-bold ${
                                b.costChangeAmount > 0
                                  ? 'bg-red-50 text-red-700'
                                  : b.costChangeAmount < 0
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-stone-100 text-slate-600'
                              }`}
                            >
                              {formatPriceDecimal(b.previousCostPrice)} → {formatPriceDecimal(b.costPrice!)} (
                              {b.costChangeAmount > 0 ? '+' : ''}
                              {formatPriceDecimal(b.costChangeAmount)})
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">First cost</span>
                          )}
                        </td>
                        <td className="p-3.5 text-right font-semibold text-slate-800">
                          {b.totalCost > 0 ? formatPriceDecimal(b.totalCost) : '—'}
                        </td>
                        <td className="p-3.5 text-right text-xs">
                          <span className="font-bold text-slate-700">{b.impliedOfflineSold} {b.unit}</span>{' '}
                          <span className="text-slate-400">→</span>{' '}
                          <span className="font-black text-emerald-700">{b.stockAfter} {b.unit}</span>
                        </td>
                        <td className="p-3.5 text-xs text-slate-500 max-w-xs truncate">
                          {[b.supplierName, b.notes].filter(Boolean).join(' • ') || '—'}
                        </td>
                        <td className="p-3.5 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() => setEditingBatch(b)}
                            className="text-indigo-600 hover:text-indigo-900 text-xs font-bold"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={deletingBatchId === b.id}
                            onClick={() => handleDeleteBatch(b)}
                            className="text-red-600 hover:text-red-900 text-xs font-bold disabled:opacity-40"
                          >
                            {deletingBatchId === b.id ? 'Deleting...' : 'Delete'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: MONTHLY & CUSTOM SALES REPORT */}
      {activeTab === 'REPORT' && (
        <div className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { key: 'MONTH', label: 'By Month' },
                  { key: 'TODAY', label: 'Today' },
                  { key: '7D', label: 'Last 7 Days' },
                  { key: 'CUSTOM', label: 'Custom Dates' },
                ] as { key: 'MONTH' | 'TODAY' | '7D' | 'CUSTOM'; label: string }[]
              ).map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setReportMode(m.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                    reportMode === m.key
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-stone-200 text-slate-600 hover:bg-stone-50'
                  }`}
                >
                  {m.label}
                </button>
              ))}

              {reportMode === 'MONTH' && (
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="px-3 py-1.5 bg-white border border-stone-300 rounded-lg text-xs font-bold text-slate-800"
                />
              )}

              {reportMode === 'CUSTOM' && (
                <div className="flex items-center gap-2 text-xs">
                  <input
                    type="date"
                    value={reportCustomStart}
                    onChange={(e) => setReportCustomStart(e.target.value)}
                    className="border border-stone-300 rounded-lg px-2 py-1 bg-white"
                  />
                  <span>to</span>
                  <input
                    type="date"
                    value={reportCustomEnd}
                    onChange={(e) => setReportCustomEnd(e.target.value)}
                    className="border border-stone-300 rounded-lg px-2 py-1 bg-white"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Search product in report..."
                value={reportSearch}
                onChange={(e) => setReportSearch(e.target.value)}
                className="w-full sm:w-56 px-3.5 py-2 bg-white border border-stone-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#F98866]"
              />
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={reportRows.length === 0}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold disabled:opacity-50 shrink-0"
              >
                Export CSV
              </button>
            </div>
          </div>

          {/* Period Totals Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-white border border-stone-200 rounded-2xl p-4 text-xs">
            <div>
              <div className="text-slate-500 font-bold">Total Stock Purchased</div>
              <div className="text-base font-black text-slate-900 mt-0.5">
                {formatPriceDecimal(reportTotals.purchasedSpend)}
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-bold">Online Sales Revenue</div>
              <div className="text-base font-black text-indigo-700 mt-0.5">
                {formatPriceDecimal(reportTotals.onlineRevenue)}
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-bold">Est. Total Revenue (Online + Offline)</div>
              <div className="text-base font-black text-emerald-700 mt-0.5">
                {formatPriceDecimal(reportTotals.estTotalRevenue)}
              </div>
            </div>
            <div>
              <div className="text-slate-500 font-bold">Est. Gross Profit (Tracked Costs)</div>
              <div className="text-base font-black text-slate-900 mt-0.5">
                {reportTotals.estGrossProfit !== null
                  ? formatPriceDecimal(reportTotals.estGrossProfit)
                  : '—'}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-stone-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm whitespace-nowrap">
                <thead className="bg-stone-50 text-slate-500 border-b border-stone-200">
                  <tr>
                    <th className="p-3.5 font-semibold">
                      <button type="button" onClick={() => toggleReportSort('name')} className="inline-flex items-center hover:text-slate-900">
                        Product <SortArrows active={reportSortKey === 'name'} dir={reportSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-semibold text-right">
                      <button type="button" onClick={() => toggleReportSort('purchased')} className="inline-flex items-center hover:text-slate-900">
                        Purchased <SortArrows active={reportSortKey === 'purchased'} dir={reportSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-semibold text-right">
                      <button type="button" onClick={() => toggleReportSort('cost')} className="inline-flex items-center hover:text-slate-900">
                        Avg / Latest Cost <SortArrows active={reportSortKey === 'cost'} dir={reportSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-semibold text-right">
                      <button type="button" onClick={() => toggleReportSort('online')} className="inline-flex items-center hover:text-slate-900">
                        Online Sold <SortArrows active={reportSortKey === 'online'} dir={reportSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-semibold text-right">
                      <button type="button" onClick={() => toggleReportSort('offline')} className="inline-flex items-center hover:text-slate-900">
                        Offline Sold <SortArrows active={reportSortKey === 'offline'} dir={reportSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-semibold text-right">
                      <button type="button" onClick={() => toggleReportSort('totalSold')} className="inline-flex items-center hover:text-slate-900">
                        Total Sold <SortArrows active={reportSortKey === 'totalSold'} dir={reportSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-semibold text-right">
                      <button type="button" onClick={() => toggleReportSort('revenue')} className="inline-flex items-center hover:text-slate-900">
                        Est. Revenue <SortArrows active={reportSortKey === 'revenue'} dir={reportSortDir} />
                      </button>
                    </th>
                    <th className="p-3.5 font-semibold text-right">
                      <button type="button" onClick={() => toggleReportSort('profit')} className="inline-flex items-center hover:text-slate-900">
                        Est. Profit <SortArrows active={reportSortKey === 'profit'} dir={reportSortDir} />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {reportRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-slate-500">
                        No purchases or sales recorded in this period yet.
                      </td>
                    </tr>
                  ) : (
                    reportRows.map((r) => (
                      <tr key={r.targetKey} className="hover:bg-stone-50/70">
                        <td className="p-3.5">
                          <div className="font-bold text-slate-900">{r.productName}</div>
                          <div className="text-xs text-slate-500">
                            {r.variantLabel} • unit: {r.unit}
                          </div>
                        </td>
                        <td className="p-3.5 text-right">
                          <div className="font-bold text-slate-800">
                            {r.purchasedQty} {r.unit}
                          </div>
                          <div className="text-xs text-slate-500">
                            {r.purchasedSpend > 0 ? formatPriceDecimal(r.purchasedSpend) : '—'}
                          </div>
                        </td>
                        <td className="p-3.5 text-right text-xs">
                          {r.avgCostPrice !== null ? (
                            <div>
                              <span className="font-bold text-slate-800">
                                Avg {formatPriceDecimal(r.avgCostPrice)}
                              </span>
                              {r.latestCostPrice !== null && r.latestCostPrice !== r.avgCostPrice && (
                                <div className="text-slate-500">
                                  Latest {formatPriceDecimal(r.latestCostPrice)}
                                </div>
                              )}
                            </div>
                          ) : r.latestCostPrice !== null ? (
                            <span className="font-bold text-slate-800">
                              Last {formatPriceDecimal(r.latestCostPrice)}
                            </span>
                          ) : (
                            <span className="text-slate-400">No cost yet</span>
                          )}
                        </td>
                        <td className="p-3.5 text-right">
                          <div className="font-bold text-indigo-700">
                            {r.onlineSoldQty} {r.unit}
                          </div>
                          <div className="text-xs text-slate-500">
                            {r.onlineRevenue > 0 ? formatPriceDecimal(r.onlineRevenue) : '—'}
                          </div>
                        </td>
                        <td className="p-3.5 text-right font-bold text-amber-800">
                          {r.offlineSoldQty} {r.unit}
                          {r.damagedQty > 0 && (
                            <div className="text-[11px] text-red-600 font-normal">
                              ({r.damagedQty} damaged)
                            </div>
                          )}
                        </td>
                        <td className="p-3.5 text-right font-black text-slate-900">
                          {r.totalSoldQty} {r.unit}
                        </td>
                        <td className="p-3.5 text-right font-bold text-emerald-700">
                          {formatPriceDecimal(r.estTotalRevenue)}
                        </td>
                        <td className="p-3.5 text-right font-bold">
                          {r.estGrossProfit !== null ? (
                            <span className={r.estGrossProfit < 0 ? 'text-red-600' : 'text-emerald-800'}>
                              {formatPriceDecimal(r.estGrossProfit)}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400 font-normal">—</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: RESTOCK ORDER LIST */}
      {activeTab === 'ORDER_LIST' && (
        <OrderListWorkspace
          stockRows={stockRows}
          targets={targets}
          restockOrderItems={restockOrderItems}
          savedTargetPrefs={savedTargetPrefs}
          orderListError={orderListError}
          subTab={orderListSubTab}
          onSubTabChange={setOrderListSubTab}
          onReceiveOrderItem={(item, matchingTarget) => {
            setReceivingOrderItem(item);
            setModalInitialTarget(matchingTarget);
            setRestockModalOpen(true);
          }}
          onRefresh={loadAllData}
        />
      )}

      {restockModalOpen && (
        <QuickRestockModal
          targets={targets}
          batches={batches}
          orders={orders}
          productsById={productsById}
          costSummaries={costSummaries}
          savedTargetPrefs={savedTargetPrefs}
          initialTarget={modalInitialTarget}
          receivingOrderItem={receivingOrderItem}
          onClose={() => {
            setRestockModalOpen(false);
            setModalInitialTarget(null);
            setReceivingOrderItem(null);
          }}
          onSaved={loadAllData}
        />
      )}

      {editingBatch && (
        <EditBatchModal
          batch={editingBatch}
          orders={orders}
          productsById={productsById}
          onClose={() => setEditingBatch(null)}
          onSaved={loadAllData}
        />
      )}
    </div>
  );
}
