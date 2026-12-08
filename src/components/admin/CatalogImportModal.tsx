'use client';

import { useState } from 'react';
import { CatalogImportPreview } from '@/lib/excelCatalogUtils';
import { commitCatalogImport } from '@/lib/excelCatalogService';
import { formatPriceDecimal } from '@/lib/utils';

interface CatalogImportModalProps {
  fileName: string;
  preview: CatalogImportPreview;
  onClose: () => void;
  onApplied: (result: { created: number; updated: number }) => void;
}

export default function CatalogImportModal({
  fileName,
  preview,
  onClose,
  onApplied,
}: CatalogImportModalProps) {
  const [isApplying, setIsApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);

  const totalChanges = preview.creates.length + preview.updates.length;

  const handleApply = async () => {
    try {
      setIsApplying(true);
      setApplyError(null);
      const result = await commitCatalogImport(preview);
      onApplied(result);
    } catch (err: unknown) {
      setApplyError(err instanceof Error ? err.message : 'Failed to apply catalog import.');
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden border border-stone-200">
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-stone-200 bg-stone-50">
          <div>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">Import Catalog Preview</h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate max-w-md">{fileName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 hover:bg-stone-200 rounded-full text-slate-500"
            aria-label="Close preview"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Summary Badges */}
        <div className="p-4 sm:p-5 border-b border-stone-200 flex flex-wrap gap-2 text-xs font-bold">
          <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
            {preview.creates.length} New
          </span>
          <span className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200">
            {preview.updates.length} Updates
          </span>
          <span className="px-3 py-1 rounded-full bg-stone-100 text-slate-600 border border-stone-200">
            {preview.unchangedCount} Unchanged (Skipped)
          </span>
          {preview.errors.length > 0 && (
            <span className="px-3 py-1 rounded-full bg-red-50 text-red-700 border border-red-200">
              {preview.errors.length} Errors
            </span>
          )}
        </div>

        {/* Content */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
          {preview.errors.length > 0 && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 space-y-1.5">
              <div className="text-xs font-extrabold text-red-800 uppercase">
                Please fix these rows before importing:
              </div>
              <ul className="list-disc pl-5 text-xs text-red-700 space-y-1 max-h-48 overflow-y-auto">
                {preview.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {totalChanges === 0 && preview.errors.length === 0 && (
            <div className="bg-stone-50 border border-stone-200 rounded-xl p-6 text-center text-sm text-slate-600">
              All rows match your existing catalog — there are no changes to apply.
            </div>
          )}

          {totalChanges > 0 && (
            <>
              <div className="text-xs text-slate-600 bg-amber-50/70 border border-amber-200 rounded-xl px-3 py-2">
                Existing stock quantities and existing images (when left blank in Excel) are safely preserved.
              </div>

              <div className="border border-stone-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs whitespace-nowrap">
                    <thead className="bg-stone-50 text-slate-500 border-b border-stone-200">
                      <tr>
                        <th className="p-3 font-semibold">Row</th>
                        <th className="p-3 font-semibold">Action</th>
                        <th className="p-3 font-semibold">Product</th>
                        <th className="p-3 font-semibold">Category / Mode</th>
                        <th className="p-3 font-semibold text-right">Price / MRP</th>
                        <th className="p-3 font-semibold">Changes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {[...preview.creates, ...preview.updates].map((ch) => (
                        <tr key={`${ch.rowNumber}-${ch.slug}`} className="hover:bg-stone-50/70">
                          <td className="p-3 text-slate-500">{ch.rowNumber}</td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded font-extrabold ${
                                ch.action === 'CREATE'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-indigo-50 text-indigo-700'
                              }`}
                            >
                              {ch.action}
                            </span>
                          </td>
                          <td className="p-3">
                            <div className="font-bold text-slate-900">{ch.name}</div>
                            <div className="text-slate-500">{ch.variantLabel}</div>
                          </td>
                          <td className="p-3">
                            <div className="font-semibold text-slate-700">{ch.payload.category}</div>
                            <div className="text-slate-500">{ch.payload.sellingMode}</div>
                          </td>
                          <td className="p-3 text-right font-bold text-slate-800">
                            {formatPriceDecimal(ch.payload.sellingPrice)}
                            <div className="text-[11px] font-normal text-slate-500">
                              MRP {formatPriceDecimal(ch.payload.mrp)}
                            </div>
                          </td>
                          <td className="p-3 text-slate-600 max-w-xs truncate">
                            {ch.changedFields.join(', ')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {applyError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-semibold text-red-700">
              {applyError}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 sm:p-5 border-t border-stone-200 bg-stone-50 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-bold text-slate-700 bg-white border border-stone-300 rounded-xl hover:bg-stone-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!preview.valid || totalChanges === 0 || isApplying}
            onClick={handleApply}
            className="px-5 py-2 text-sm font-extrabold text-white bg-slate-900 hover:bg-slate-800 rounded-xl shadow-xs disabled:opacity-40"
          >
            {isApplying ? 'Applying...' : `Apply ${totalChanges} Change${totalChanges === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
}
