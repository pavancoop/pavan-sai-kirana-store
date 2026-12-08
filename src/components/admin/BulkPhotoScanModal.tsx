'use client';

import { useState } from 'react';
import { categories } from '@/data/categories';
import { Product } from '@/types';
import { extractProductDetailsFromImages } from '@/lib/aiProductScanner';
import { uploadProductImage } from '@/lib/imageService';
import { ExtractedProductDraft } from '@/lib/productExtractorUtils';
import {
  ALLOWED_UNITS,
  buildCatalogImportPreview,
  RawCatalogRow,
} from '@/lib/excelCatalogUtils';
import { commitCatalogImport, downloadCatalogWorkbook } from '@/lib/excelCatalogService';

interface ScannedRowItem {
  localId: string;
  file?: File;
  previewUrl?: string;
  imageUrl: string;
  status: 'PENDING' | 'SCANNING' | 'READY' | 'ERROR';
  error?: string;
  draft: ExtractedProductDraft;
}

interface BulkPhotoScanModalProps {
  existingProducts: Product[];
  existingSubcategories: string[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export default function BulkPhotoScanModal({
  existingProducts,
  existingSubcategories,
  onClose,
  onSaved,
}: BulkPhotoScanModalProps) {
  const [items, setItems] = useState<ScannedRowItem[]>([]);
  const [namesText, setNamesText] = useState('');
  const [isScanningAll, setIsScanningAll] = useState(false);
  const [isSavingAll, setIsSavingAll] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const newItems: ScannedRowItem[] = files.map((file, idx) => ({
      localId: `file_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      file,
      previewUrl: URL.createObjectURL(file),
      imageUrl: '',
      status: 'PENDING',
      draft: {
        name: file.name.replace(/\.[^.]+$/, ''),
        brand: '',
        category: 'other',
        subcategory: '',
        sellingMode: 'PACKAGED',
        weight: '1',
        unit: 'pack',
        mrp: 0,
        sellingPrice: 0,
        description: '',
        searchKeywords: [],
      },
    }));

    setItems((prev) => [...prev, ...newItems]);
    e.target.value = '';
  };

  const handleAddNameLines = () => {
    const lines = namesText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const newItems: ScannedRowItem[] = lines.map((line, idx) => ({
      localId: `name_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      imageUrl: '',
      status: 'PENDING',
      draft: {
        name: line,
        brand: '',
        category: 'other',
        subcategory: '',
        sellingMode: 'PACKAGED',
        weight: '1',
        unit: 'pack',
        mrp: 0,
        sellingPrice: 0,
        description: '',
        searchKeywords: [],
      },
    }));

    setItems((prev) => [...prev, ...newItems]);
    setNamesText('');
  };

  const updateDraft = (localId: string, patch: Partial<ExtractedProductDraft>) => {
    setItems((prev) =>
      prev.map((it) => (it.localId === localId ? { ...it, draft: { ...it.draft, ...patch } } : it))
    );
  };

  const removeItem = (localId: string) => {
    setItems((prev) => {
      const target = prev.find((i) => i.localId === localId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.localId !== localId);
    });
  };

  const handleScanPending = async () => {
    setGlobalError(null);
    const pendingIndices = items
      .map((it, idx) => ({ it, idx }))
      .filter(({ it }) => it.status === 'PENDING' || it.status === 'ERROR');

    if (pendingIndices.length === 0) return;
    setIsScanningAll(true);

    // Process one by one to stay respectful of Gemini Free Tier RPM limits
    for (const { it } of pendingIndices) {
      setItems((prev) =>
        prev.map((row) =>
          row.localId === it.localId ? { ...row, status: 'SCANNING', error: undefined } : row
        )
      );

      try {
        const [extracted, uploadedUrl] = await Promise.all([
          extractProductDetailsFromImages({
            files: it.file ? [it.file] : [],
            hintName: it.file ? undefined : it.draft.name,
            existingSubcategories,
          }),
          it.file && !it.imageUrl
            ? uploadProductImage(it.file).catch(() => '')
            : Promise.resolve(it.imageUrl),
        ]);

        setItems((prev) =>
          prev.map((row) =>
            row.localId === it.localId
              ? {
                  ...row,
                  status: 'READY',
                  imageUrl: uploadedUrl || row.imageUrl,
                  draft: extracted,
                }
              : row
          )
        );
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Scan failed';
        setItems((prev) =>
          prev.map((row) =>
            row.localId === it.localId ? { ...row, status: 'ERROR', error: message } : row
          )
        );
        if (/GEMINI_API_KEY|API_KEY|rate limit/i.test(message)) {
          setGlobalError(message);
          break;
        }
      }
    }

    setIsScanningAll(false);
  };

  const readyItems = items.filter((i) => i.status === 'READY');
  const pendingCount = items.filter((i) => i.status === 'PENDING' || i.status === 'ERROR').length;

  const toRawRows = (): RawCatalogRow[] => {
    return readyItems.map((it, idx) => ({
      rowNumber: idx + 2,
      name: it.draft.name,
      brand: it.draft.brand,
      category: it.draft.category,
      subcategory: it.draft.subcategory,
      sellingMode: it.draft.sellingMode,
      weight: it.draft.weight,
      unit: it.draft.unit,
      sellingPrice: it.draft.sellingPrice,
      mrp: it.draft.mrp,
      stockStatus: 'in_stock',
      active: 'TRUE',
      imageUrl: it.imageUrl,
      description: it.draft.description,
      searchKeywords: it.draft.searchKeywords.join(', '),
    }));
  };

  const handleSaveAll = async () => {
    if (readyItems.length === 0) return;
    setGlobalError(null);
    setIsSavingAll(true);

    try {
      const preview = buildCatalogImportPreview(toRawRows(), existingProducts);
      if (!preview.valid) {
        setGlobalError(preview.errors.join(' | '));
        return;
      }
      const res = await commitCatalogImport(preview);
      await onSaved();
      alert(`Saved scanned products! Created: ${res.created}, Updated: ${res.updated}.`);
      onClose();
    } catch (err: unknown) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to save products.');
    } finally {
      setIsSavingAll(false);
    }
  };

  const handleDownloadAsExcel = async () => {
    if (readyItems.length === 0) return;
    const preview = buildCatalogImportPreview(toRawRows(), existingProducts);
    if (!preview.valid) {
      setGlobalError(preview.errors.join(' | '));
      return;
    }
    const tempProducts: Product[] = [...preview.creates, ...preview.updates].map((c, idx) => ({
      id: c.existingId || `temp_${idx}`,
      ...c.payload,
    }));
    await downloadCatalogWorkbook(tempProducts, 'EXPORT');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden border border-stone-200">
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-stone-200 bg-[#FFF2D7]/60">
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
              📸 AI Packaged Product Scanner
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Upload packaged item photos (or paste product names) to extract Name, Brand, Category, Weight, and MRP, then review &amp; save.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 hover:bg-stone-200/70 rounded-full text-slate-500"
            aria-label="Close scanner"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Add Inputs */}
        <div className="p-4 sm:p-5 border-b border-stone-200 bg-stone-50 grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700">
              1. Add Packaged Product Photos (Select 1 or many)
            </label>
            <label className="flex items-center justify-center gap-2 px-4 py-3 bg-white border-2 border-dashed border-orange-300 rounded-xl cursor-pointer hover:bg-orange-50/50 text-xs font-bold text-[#c24b27]">
              <input
                type="file"
                accept="image/jpeg,image/jpg,image/png,image/webp"
                multiple
                onChange={handleFilesSelected}
                className="hidden"
              />
              <span>📷 Choose Product Photos (JPG / PNG / WEBP)</span>
            </label>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700">
              Or Paste Packaged Product Names (1 per line, no photo needed)
            </label>
            <div className="flex gap-2">
              <textarea
                rows={2}
                placeholder={'Freedom Refined Sunflower Oil 1L\nAashirvaad Shudh Chakki Atta 5kg\nBrooke Bond Red Label Tea 500g'}
                value={namesText}
                onChange={(e) => setNamesText(e.target.value)}
                className="flex-1 px-3 py-1.5 bg-white border border-stone-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-[#F98866]"
              />
              <button
                type="button"
                onClick={handleAddNameLines}
                disabled={!namesText.trim()}
                className="px-3 py-1.5 bg-white border border-stone-300 hover:bg-stone-100 rounded-xl text-xs font-bold text-slate-700 disabled:opacity-40"
              >
                + Queue
              </button>
            </div>
          </div>
        </div>

        {/* Controls & Errors */}
        <div className="px-4 sm:px-5 py-3 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-slate-600 font-semibold">
            Queued: <strong className="text-slate-900">{items.length}</strong> • Ready:{' '}
            <strong className="text-emerald-700">{readyItems.length}</strong> • Pending:{' '}
            <strong className="text-amber-700">{pendingCount}</strong>
          </div>
          <button
            type="button"
            onClick={handleScanPending}
            disabled={isScanningAll || pendingCount === 0}
            className="px-4 py-2 bg-[#F98866] hover:bg-[#e56b46] text-white text-xs font-extrabold rounded-xl shadow-xs disabled:opacity-40"
          >
            {isScanningAll ? 'Scanning Queue...' : `✨ Scan ${pendingCount} Pending Item${pendingCount === 1 ? '' : 's'}`}
          </button>
        </div>

        {globalError && (
          <div className="mx-4 sm:mx-5 mt-3 p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700">
            {globalError}
          </div>
        )}

        {/* Review Table */}
        <div className="p-4 sm:p-5 overflow-auto flex-1">
          <datalist id="bulk-scan-subcategories">
            {existingSubcategories.map((sub) => (
              <option key={sub} value={sub} />
            ))}
          </datalist>
          {items.length === 0 ? (
            <div className="text-center py-12 text-sm text-slate-500">
              Select product photos or paste product names above, then click <strong>Scan</strong>.
            </div>
          ) : (
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-stone-50 text-slate-500 border-b border-stone-200">
                <tr>
                  <th className="p-2.5 font-semibold">Photo</th>
                  <th className="p-2.5 font-semibold">Status</th>
                  <th className="p-2.5 font-semibold">Product Name</th>
                  <th className="p-2.5 font-semibold">Brand</th>
                  <th className="p-2.5 font-semibold">Category</th>
                  <th className="p-2.5 font-semibold">Subcategory</th>
                  <th className="p-2.5 font-semibold">Weight &amp; Unit</th>
                  <th className="p-2.5 font-semibold">MRP (₹)</th>
                  <th className="p-2.5 font-semibold">Selling (₹)</th>
                  <th className="p-2.5 font-semibold text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {items.map((it) => (
                  <tr key={it.localId} className="hover:bg-stone-50/70 align-top">
                    <td className="p-2.5">
                      <div className="w-11 h-11 rounded-lg bg-stone-100 border border-stone-200 overflow-hidden flex items-center justify-center">
                        {it.imageUrl || it.previewUrl ? (
                          <img
                            src={it.imageUrl || it.previewUrl}
                            alt={it.draft.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-base">📦</span>
                        )}
                      </div>
                    </td>
                    <td className="p-2.5">
                      {it.status === 'PENDING' && (
                        <span className="px-2 py-0.5 rounded bg-stone-100 text-slate-600 font-bold">Pending</span>
                      )}
                      {it.status === 'SCANNING' && (
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">Scanning...</span>
                      )}
                      {it.status === 'READY' && (
                        <div>
                          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">Ready</span>
                          {it.draft.confidenceNote && (
                            <div className="text-[10px] text-amber-700 mt-1 max-w-[140px] whitespace-normal">
                              {it.draft.confidenceNote}
                            </div>
                          )}
                        </div>
                      )}
                      {it.status === 'ERROR' && (
                        <div>
                          <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 font-bold">Error</span>
                          <div className="text-[10px] text-red-600 mt-1 max-w-[140px] whitespace-normal">
                            {it.error}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="p-2.5">
                      <input
                        type="text"
                        value={it.draft.name}
                        onChange={(e) => updateDraft(it.localId, { name: e.target.value })}
                        className="w-48 px-2 py-1 border border-stone-300 rounded text-xs font-semibold"
                      />
                    </td>
                    <td className="p-2.5">
                      <input
                        type="text"
                        value={it.draft.brand}
                        onChange={(e) => updateDraft(it.localId, { brand: e.target.value })}
                        className="w-28 px-2 py-1 border border-stone-300 rounded text-xs"
                      />
                    </td>
                    <td className="p-2.5">
                      <select
                        value={it.draft.category}
                        onChange={(e) => updateDraft(it.localId, { category: e.target.value })}
                        className="w-36 px-2 py-1 border border-stone-300 rounded text-xs"
                      >
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2.5">
                      <input
                        type="text"
                        list="bulk-scan-subcategories"
                        value={it.draft.subcategory}
                        onChange={(e) => updateDraft(it.localId, { subcategory: e.target.value })}
                        className="w-32 px-2 py-1 border border-stone-300 rounded text-xs"
                        placeholder="e.g. tea"
                      />
                    </td>
                    <td className="p-2.5">
                      <div className="flex gap-1">
                        <input
                          type="text"
                          value={it.draft.weight}
                          onChange={(e) => updateDraft(it.localId, { weight: e.target.value })}
                          className="w-14 px-2 py-1 border border-stone-300 rounded text-xs"
                        />
                        <select
                          value={it.draft.unit}
                          onChange={(e) => updateDraft(it.localId, { unit: e.target.value })}
                          className="w-16 px-1 py-1 border border-stone-300 rounded text-xs"
                        >
                          {ALLOWED_UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                    <td className="p-2.5">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={it.draft.mrp}
                        onChange={(e) => updateDraft(it.localId, { mrp: Number(e.target.value) || 0 })}
                        className="w-20 px-2 py-1 border border-stone-300 rounded text-xs"
                      />
                    </td>
                    <td className="p-2.5">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={it.draft.sellingPrice}
                        onChange={(e) =>
                          updateDraft(it.localId, { sellingPrice: Number(e.target.value) || 0 })
                        }
                        className="w-20 px-2 py-1 border border-stone-300 rounded text-xs font-bold"
                      />
                    </td>
                    <td className="p-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => removeItem(it.localId)}
                        className="text-red-600 hover:underline font-bold"
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 sm:p-5 border-t border-stone-200 bg-stone-50 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleDownloadAsExcel}
            disabled={readyItems.length === 0}
            className="px-4 py-2 text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl hover:bg-emerald-100 disabled:opacity-40"
          >
            Download Ready Items as Excel (.xlsx)
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-bold text-slate-700 bg-white border border-stone-300 rounded-xl hover:bg-stone-50"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handleSaveAll}
              disabled={readyItems.length === 0 || isSavingAll}
              className="px-5 py-2 text-sm font-extrabold text-white bg-slate-900 hover:bg-slate-800 rounded-xl shadow-xs disabled:opacity-40"
            >
              {isSavingAll
                ? 'Saving...'
                : `Save ${readyItems.length} Product${readyItems.length === 1 ? '' : 's'} to Store`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
