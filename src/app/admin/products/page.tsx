'use client';

import { useEffect, useState, useRef, useMemo } from 'react';
import { getProducts, deleteProduct, deleteAllProducts, seedDemoProducts, saveProductGroup } from '@/lib/productService';
import { getOrders } from '@/lib/orderService';
import { getProductCostSummaries, getStockBatches } from '@/lib/inventoryService';
import { downloadCatalogWorkbook, parseCatalogUploadFile } from '@/lib/excelCatalogService';
import { CatalogImportPreview } from '@/lib/excelCatalogUtils';
import { Order, Product, ProductCostSummary, ProductGroup, StockBatch } from '@/types';
import { isFirebaseConfigured } from '@/lib/firebase';
import ProductFormDialog from '@/components/admin/ProductFormDialog';
import QuickRestockModal from '@/components/admin/QuickRestockModal';
import CatalogImportModal from '@/components/admin/CatalogImportModal';
import BulkPhotoScanModal from '@/components/admin/BulkPhotoScanModal';
import { formatPrice, groupProductsByName } from '@/lib/utils';
import { getInventoryTargetsFromGroups, getTargetInfoForVariant, InventoryTargetInfo } from '@/lib/inventoryUtils';
import { resolveProductImage } from '@/lib/imageResolver';

export default function AdminProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSeeding, setIsSeeding] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isDeletingAll, setIsDeletingAll] = useState(false);
  const [firebaseConfigured, setFirebaseConfigured] = useState(true);
  
  const [editingGroup, setEditingGroup] = useState<ProductGroup | undefined>();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [importPreview, setImportPreview] = useState<CatalogImportPreview | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [isAiScanOpen, setIsAiScanOpen] = useState(false);

  const existingSubcategories = useMemo(() => {
    return Array.from(new Set(products.map(p => (p.subcategory || '').trim()).filter(Boolean))).sort();
  }, [products]);

  const [restockOpen, setRestockOpen] = useState(false);
  const [restockTarget, setRestockTarget] = useState<InventoryTargetInfo | null>(null);
  const [restockSearch, setRestockSearch] = useState('');
  const [invOrders, setInvOrders] = useState<Order[]>([]);
  const [invBatches, setInvBatches] = useState<StockBatch[]>([]);
  const [invSummaries, setInvSummaries] = useState<Map<string, ProductCostSummary>>(new Map());
  const [isLoadingRestock, setIsLoadingRestock] = useState(false);

  const fetchProducts = async () => {
    try {
      setIsLoading(true);
      if (!isFirebaseConfigured()) {
        setFirebaseConfigured(false);
        setIsLoading(false);
        return;
      }
      const fetched = await getProducts();
      setProducts(fetched);
    } catch (err) {
      console.error('Failed to fetch products:', err);
      setError('Could not load products.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!isFirebaseConfigured()) {
          if (!cancelled) setFirebaseConfigured(false);
          return;
        }
        const fetched = await getProducts();
        if (!cancelled) setProducts(fetched);
      } catch (err) {
        console.error('Failed to fetch products:', err);
        if (!cancelled) setError('Could not load products.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSeed = async () => {
    if (!confirm('Load demo products into the database?')) return;
    setIsSeeding(true);
    try {
      await seedDemoProducts();
      await fetchProducts();
    } catch (err) {
      console.error(err);
      alert('Failed to load demo products');
    } finally {
      setIsSeeding(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsImporting(true);
    try {
      const preview = await parseCatalogUploadFile(file, products);
      setImportFileName(file.name);
      setImportPreview(preview);
    } catch (err) {
      console.error(err);
      alert('Could not read Excel/CSV file. Please use the .xlsx template or exported catalog.');
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      setIsExporting(true);
      await downloadCatalogWorkbook(products, 'TEMPLATE');
    } catch (err) {
      console.error(err);
      alert('Failed to generate Excel template.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportCatalog = async () => {
    try {
      setIsExporting(true);
      await downloadCatalogWorkbook(products, 'EXPORT');
    } catch (err) {
      console.error(err);
      alert('Failed to export catalog to Excel.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleSaveGroup = async (baseDetails: Partial<Product>, variants: Product[], deletedIds: string[]) => {
    await saveProductGroup(baseDetails, variants, deletedIds);
    setIsFormOpen(false);
    setEditingGroup(undefined);
    fetchProducts();
  };

  const handleDeleteGroup = async (group: ProductGroup) => {
    if (!confirm(`Are you sure you want to delete all variants of ${group.name}?`)) return;
    try {
      // We could use a batch here, but Promise.all is fine for a small number of variants
      await Promise.all(group.variants.map(v => deleteProduct(v.id)));
      fetchProducts();
    } catch (err) {
      console.error(err);
      alert('Failed to delete product group');
    }
  };

  const handleDeleteAll = async () => {
    if (!confirm('WARNING: Are you absolutely sure you want to delete ALL products? This action cannot be undone.')) return;
    setIsDeletingAll(true);
    try {
      await deleteAllProducts();
      await fetchProducts();
    } catch (err) {
      console.error(err);
      alert('Failed to delete all products');
    } finally {
      setIsDeletingAll(false);
    }
  };

  const filteredGroups = useMemo(() => {
    let filtered = products;
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim();
      filtered = products.filter(p => 
        p.name.toLowerCase().includes(query) || 
        p.category.toLowerCase().includes(query) || 
        p.brand.toLowerCase().includes(query)
      );
    }
    // We group them just like the storefront, but we don't filter out inactive variants!
    // We want the admin to see everything. The standard groupProductsByName doesn't filter inactive, 
    // it just groups them. Wait, let's just group them.
    return groupProductsByName(filtered);
  }, [products, searchQuery]);

  const allGroups = useMemo(() => groupProductsByName(products), [products]);
  const allTargets = useMemo(() => getInventoryTargetsFromGroups(allGroups), [allGroups]);
  const productsById = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach(p => map.set(p.id, p));
    return map;
  }, [products]);

  const handleOpenRestock = async (group: ProductGroup) => {
    setIsLoadingRestock(true);
    try {
      const [ordersData, batchesData, summariesData] = await Promise.all([
        getOrders(),
        getStockBatches(),
        getProductCostSummaries(),
      ]);
      setInvOrders(ordersData);
      setInvBatches(batchesData);
      setInvSummaries(summariesData);

      const isLoose = group.sellingMode === 'LOOSE' || group.variants.some(v => v.sellingMode === 'LOOSE');
      if (isLoose || group.variants.length === 1) {
        const target = getTargetInfoForVariant(group.variants[0], group.variants);
        setRestockTarget(target);
        setRestockSearch('');
      } else {
        setRestockTarget(null);
        setRestockSearch(group.name);
      }
      setRestockOpen(true);
    } catch (err) {
      console.error('Failed to open restock dialog:', err);
      alert('Could not load inventory batches. Check Firestore permissions.');
    } finally {
      setIsLoadingRestock(false);
    }
  };

  if (!firebaseConfigured) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">Products</h1>
          <p className="text-slate-500 text-sm mt-1">Manage store inventory</p>
        </div>
        <div className="bg-amber-50 border border-amber-200 p-6 rounded-2xl text-amber-900 text-center">
          <div className="text-3xl mb-3">⚠️</div>
          <h2 className="text-lg font-bold">Firebase Not Configured</h2>
          <p className="mt-2 text-sm max-w-md mx-auto">
            The Admin Dashboard requires a real Firebase connection to manage products.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0F172A]">Products</h1>
          <p className="text-[#64748B] text-sm mt-1">Manage your catalog and inventory</p>
        </div>
        
        <div className="flex flex-col sm:flex-row gap-3">
          {/* Search Bar */}
          <div className="relative w-full sm:w-64 shrink-0">
            <svg className="absolute left-3 top-3 w-4 h-4 text-[#64748B] pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
            <input 
              type="text" 
              placeholder="Search products..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-white border border-[#E2E8F0] rounded-xl text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0C831F]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button 
              onClick={fetchProducts}
              disabled={isLoading}
              className="px-3.5 py-2 bg-white border border-[#E2E8F0] text-sm font-bold text-[#0F172A] rounded-full hover:bg-[#F8FAFC] shadow-2xs disabled:opacity-50"
            >
              Refresh
            </button>

            <button 
              disabled={isExporting || products.length === 0}
              onClick={handleExportCatalog}
              className="px-3.5 py-2 bg-white text-[#0F172A] border border-[#E2E8F0] text-sm font-bold rounded-full hover:bg-[#F8FAFC] shadow-2xs disabled:opacity-50"
            >
              {isExporting ? 'Exporting...' : 'Export (.xlsx)'}
            </button>
            
            <button 
              disabled={isImporting}
              onClick={() => fileInputRef.current?.click()}
              className="px-3.5 py-2 bg-white text-[#0F172A] border border-[#E2E8F0] text-sm font-bold rounded-full hover:bg-[#F8FAFC] shadow-2xs flex items-center gap-1.5"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
              {isImporting ? 'Reading...' : 'Import Excel'}
            </button>
            <input 
              type="file" 
              accept=".xlsx,.xls,.csv" 
              className="hidden" 
              ref={fileInputRef} 
              onChange={handleFileUpload} 
            />
            
            <button 
              onClick={handleDownloadTemplate}
              disabled={isExporting}
              className="text-xs font-bold text-[#64748B] hover:text-[#EA580C] underline decoration-[#CBD5E1] hover:decoration-[#EA580C] underline-offset-4 px-1"
            >
              Template (.xlsx)
            </button>

            <button
              type="button"
              onClick={() => setIsAiScanOpen(true)}
              className="px-3.5 py-2 bg-white text-[#EA580C] border border-[#F97316] text-sm font-extrabold rounded-full hover:bg-[#FFF7ED] shadow-2xs flex items-center gap-1.5"
            >
              <span>📸</span>
              <span>AI Photo Scan</span>
            </button>

            {products.length > 0 && (
              <button 
                onClick={handleDeleteAll}
                disabled={isDeletingAll}
                className="px-3.5 py-2 bg-red-50 text-red-600 border border-red-200 text-sm font-bold rounded-full hover:bg-red-100 shadow-2xs flex items-center gap-2 disabled:opacity-50"
              >
                {isDeletingAll ? 'Deleting...' : 'Delete All'}
              </button>
            )}

            {products.length === 0 && !isLoading && (
              <button 
                onClick={handleSeed}
                disabled={isSeeding}
                className="px-4 py-2 bg-[#FFF7ED] text-[#C2410C] border border-[#FED7AA] text-sm font-bold rounded-full hover:bg-[#FFEDD5] shadow-2xs"
              >
                {isSeeding ? 'Loading...' : 'Demo Data'}
              </button>
            )}
            
            <button 
              onClick={() => {
                setEditingGroup(undefined);
                setIsFormOpen(true);
              }}
              className="px-4 py-2 bg-[#0C831F] text-white text-sm font-bold rounded-full hover:bg-[#076316] shadow-xs flex items-center gap-1.5"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" /></svg>
              Add Product
            </button>
          </div>
        </div>
      </div>

      {error ? (
        <div className="bg-red-50 p-4 rounded-xl text-red-800 text-sm">{error}</div>
      ) : isLoading && products.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-12 text-center text-[#64748B]">
          Loading products...
        </div>
      ) : products.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-12 text-center">
          <div className="text-4xl mb-4">🛒</div>
          <h3 className="text-lg font-bold text-[#0F172A]">No Products Yet</h3>
          <p className="text-[#64748B] mt-1">Add your first product or load demo data.</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm whitespace-nowrap">
              <thead className="bg-[#F8FAFC] text-[#64748B] border-b border-[#E2E8F0]">
                <tr>
                  <th className="p-4 font-bold text-xs uppercase tracking-wider">Product</th>
                  <th className="p-4 font-bold text-xs uppercase tracking-wider">Category</th>
                  <th className="p-4 font-bold text-xs uppercase tracking-wider text-right">Price</th>
                  <th className="p-4 font-bold text-xs uppercase tracking-wider text-center">Status</th>
                  <th className="p-4 font-bold text-xs uppercase tracking-wider text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredGroups.map((group) => {
                  const resolvedImage = resolveProductImage(group);
                  return (
                  <tr key={group.id} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="p-4 flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-[#F1F5F9] border border-[#E2E8F0] flex items-center justify-center shrink-0 overflow-hidden p-0.5">
                        {resolvedImage.type === 'image' ? (
                          <img src={resolvedImage.src} alt={group.name} className="w-full h-full object-contain rounded" />
                        ) : (
                          <span className="text-xl">{resolvedImage.src}</span>
                        )}
                      </div>
                      <div>
                        <div className="font-bold text-[#0F172A]">{group.name}</div>
                        <div className="text-xs text-[#64748B]">{group.variants.length} Variant{group.variants.length !== 1 ? 's' : ''}</div>
                      </div>
                    </td>
                    <td className="p-4">
                      <span className="px-2.5 py-1 bg-[#F1F5F9] border border-[#E2E8F0] text-[#475569] font-semibold rounded-full text-xs">{group.category}</span>
                    </td>
                    <td className="p-4 text-right font-extrabold text-[#0F172A]">
                      From {formatPrice(group.minPrice)}
                    </td>
                    <td className="p-4 text-center">
                      <span className="inline-flex px-2 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[#F1F5F9] text-[#475569]">
                        Group
                      </span>
                    </td>
                    <td className="p-4 text-right space-x-2">
                      <button 
                        onClick={() => handleOpenRestock(group)}
                        disabled={isLoadingRestock}
                        className="px-3 py-1 bg-white border border-[#0C831F] text-[#0C831F] hover:bg-[#ECFDF5] rounded-lg text-xs font-extrabold transition-colors disabled:opacity-50"
                      >
                        + Restock
                      </button>
                      <button 
                        onClick={() => { setEditingGroup(group); setIsFormOpen(true); }}
                        className="px-2.5 py-1 bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#0F172A] rounded-lg text-xs font-bold"
                      >
                        Edit
                      </button>
                      <button 
                        onClick={() => handleDeleteGroup(group)}
                        className="text-red-600 hover:text-red-800 text-xs font-bold px-1.5"
                      >
                        Delete All
                      </button>
                    </td>
                  </tr>
                )})}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isFormOpen && (
        <ProductFormDialog 
          group={editingGroup}
          existingSubcategories={existingSubcategories}
          onClose={() => { setIsFormOpen(false); setEditingGroup(undefined); }} 
          onSave={handleSaveGroup} 
        />
      )}

      {isAiScanOpen && (
        <BulkPhotoScanModal
          existingProducts={products}
          existingSubcategories={existingSubcategories}
          onClose={() => setIsAiScanOpen(false)}
          onSaved={fetchProducts}
        />
      )}

      {restockOpen && (
        <QuickRestockModal
          targets={allTargets}
          batches={invBatches}
          orders={invOrders}
          productsById={productsById}
          costSummaries={invSummaries}
          initialTarget={restockTarget}
          initialSearch={restockSearch}
          onClose={() => {
            setRestockOpen(false);
            setRestockTarget(null);
            setRestockSearch('');
          }}
          onSaved={fetchProducts}
        />
      )}

      {importPreview && (
        <CatalogImportModal
          fileName={importFileName}
          preview={importPreview}
          onClose={() => {
            setImportPreview(null);
            setImportFileName('');
          }}
          onApplied={async ({ created, updated }) => {
            setImportPreview(null);
            setImportFileName('');
            await fetchProducts();
            alert(`Catalog import complete! Created: ${created}, Updated: ${updated}.`);
          }}
        />
      )}
    </div>
  );
}
