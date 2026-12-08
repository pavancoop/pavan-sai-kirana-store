'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Product, ProductGroup } from '@/types';
import { useCart } from '@/context/CartContext';
import { formatPrice, groupProductsByName } from '@/lib/utils';
import { resolveProductImage } from '@/lib/imageResolver';
import {
  buildSearchSuggestions,
  clearRecentSearches,
  extractSubcategoryChips,
  filterGroupsByQuery,
  filterGroupsBySubcategory,
  loadRecentSearches,
  RecentSearchEntry,
  saveRecentSearch,
} from '@/lib/searchDiscoveryUtils';
import ProductGrid from '@/components/products/ProductGrid';
import VariantSelectorDialog from '@/components/products/VariantSelectorDialog';
import FloatingCartPill from '@/components/cart/FloatingCartPill';

interface MobileSearchOverlayProps {
  isOpen: boolean;
  products: Product[];
  initialQuery?: string;
  onQueryChange: (q: string) => void;
  onClose: () => void;
  onViewCart: () => void;
  onRecentSearchesChanged?: (list: RecentSearchEntry[]) => void;
}

const POPULAR_STAPLE_TERMS = ['Oil', 'Atta', 'Rice', 'Dal', 'Sugar', 'Tea', 'Biscuits', 'Soap'];

export default function MobileSearchOverlay({
  isOpen,
  products,
  initialQuery = '',
  onQueryChange,
  onClose,
  onViewCart,
  onRecentSearchesChanged,
}: MobileSearchOverlayProps) {
  const { state, addItem, incrementItem, decrementItem, getItemQuantity } = useCart();
  const inputRef = useRef<HTMLInputElement>(null);

  const [localQuery, setLocalQuery] = useState(initialQuery);
  const [isCommitted, setIsCommitted] = useState(Boolean(initialQuery.trim()));
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('__ALL__');
  const [recentSearches, setRecentSearches] = useState<RecentSearchEntry[]>(() =>
    loadRecentSearches()
  );
  const [variantModalGroup, setVariantModalGroup] = useState<ProductGroup | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const timer = setTimeout(() => {
      if (!initialQuery.trim()) {
        inputRef.current?.focus();
      }
    }, 60);

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      clearTimeout(timer);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, initialQuery]);

  const activeGroups = useMemo(
    () => groupProductsByName(products.filter((p) => p.isActive)),
    [products]
  );

  const matchedGroups = useMemo(
    () => filterGroupsByQuery(activeGroups, localQuery),
    [activeGroups, localQuery]
  );

  const suggestions = useMemo(
    () => (localQuery.trim() && !isCommitted ? buildSearchSuggestions(products, localQuery, 6) : []),
    [products, localQuery, isCommitted]
  );

  const subcategoryChips = useMemo(
    () => (isCommitted ? extractSubcategoryChips(matchedGroups) : []),
    [isCommitted, matchedGroups]
  );

  const displayedResults = useMemo(
    () => filterGroupsBySubcategory(matchedGroups, selectedSubcategory),
    [matchedGroups, selectedSubcategory]
  );

  const trendingGroups = useMemo(() => {
    const withRealImages = activeGroups.filter((g) => resolveProductImage(g).type === 'image');
    const pool = withRealImages.length >= 6 ? withRealImages : activeGroups;
    return pool.slice(0, 8);
  }, [activeGroups]);

  const recordSearch = (query: string, thumb?: string, emoji?: string) => {
    const next = saveRecentSearch({
      query,
      thumbnailUrl: thumb,
      fallbackEmoji: emoji,
    });
    setRecentSearches(next);
    onRecentSearchesChanged?.(next);
  };

  const handleCommitSearch = (
    queryText: string,
    explicitThumb?: string,
    explicitEmoji?: string
  ) => {
    const clean = queryText.trim();
    if (!clean) return;

    setLocalQuery(clean);
    onQueryChange(clean);
    setSelectedSubcategory('__ALL__');
    setIsCommitted(true);
    inputRef.current?.blur();

    // Find best matching product image for recent search thumbnail
    const matches = filterGroupsByQuery(activeGroups, clean);
    const resolved = matches.length > 0 ? resolveProductImage(matches[0]) : null;
    recordSearch(
      clean,
      explicitThumb || (resolved?.type === 'image' ? resolved.src : undefined),
      explicitEmoji || (resolved?.type === 'emoji' ? resolved.src : '🔍')
    );
  };

  const handleClearRecent = () => {
    const next = clearRecentSearches();
    setRecentSearches(next);
    onRecentSearchesChanged?.(next);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-[#F7F8FA] flex flex-col">
      {variantModalGroup && (
        <VariantSelectorDialog
          group={variantModalGroup}
          initialVariantId={
            [...variantModalGroup.variants].sort((a, b) => a.sellingPrice - b.sellingPrice)[0].id
          }
          onClose={() => setVariantModalGroup(null)}
          onViewCart={() => {
            setVariantModalGroup(null);
            onClose();
            onViewCart();
          }}
        />
      )}

      {/* Top Search Header */}
      <div className="bg-white border-b border-[#E2E8F0] px-3 py-2.5 flex items-center gap-2 shrink-0 shadow-2xs">
        <button
          type="button"
          onClick={onClose}
          aria-label="Back to Home"
          className="p-2 -ml-1 rounded-full hover:bg-[#F1F5F9] text-[#0F172A] active:scale-95"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 19l-7-7 7-7" />
          </svg>
        </button>

        <form
          className="flex-1 relative"
          onSubmit={(e) => {
            e.preventDefault();
            if (localQuery.trim()) {
              handleCommitSearch(localQuery);
            }
          }}
        >
          <input
            ref={inputRef}
            type="text"
            inputMode="search"
            enterKeyHint="search"
            placeholder="Search for atta, dal, oil, tea and more..."
            value={localQuery}
            onChange={(e) => {
              const val = e.target.value;
              setLocalQuery(val);
              onQueryChange(val);
              setIsCommitted(false);
              setSelectedSubcategory('__ALL__');
            }}
            onFocus={() => {
              if (isCommitted && localQuery.trim()) {
                setIsCommitted(false);
              }
            }}
            className="w-full bg-[#F1F5F9] border border-[#E2E8F0] rounded-xl py-2 pl-4 pr-9 text-sm font-medium text-[#0F172A] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0C831F]"
          />
          {localQuery && (
            <button
              type="button"
              onClick={() => {
                setLocalQuery('');
                onQueryChange('');
                setIsCommitted(false);
                setSelectedSubcategory('__ALL__');
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-200 text-slate-600 flex items-center justify-center text-xs font-bold"
            >
              ✕
            </button>
          )}
        </form>
      </div>

      {/* Committed Subcategory Circular Visual Chips (Stitch Hybrid Search) */}
      {isCommitted && subcategoryChips.length > 0 && (
        <div className="bg-white border-b border-[#E2E8F0] px-3 py-2.5 shrink-0">
          <div className="flex items-center gap-3 overflow-x-auto scrollbar-hide">
            {subcategoryChips.map((chip) => {
              const isSelected = selectedSubcategory === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setSelectedSubcategory(chip.key)}
                  className="flex flex-col items-center gap-1 shrink-0 min-w-[64px] group"
                >
                  <div
                    className={`w-13 h-13 rounded-full flex items-center justify-center overflow-hidden border-2 transition-all p-0.5 ${
                      isSelected
                        ? 'border-[#0C831F] ring-2 ring-[#0C831F]/20 bg-[#ECFDF5] scale-105'
                        : 'border-[#E2E8F0] bg-[#F8FAFC] group-hover:border-[#0C831F]/40'
                    }`}
                  >
                    {chip.thumbnailUrl ? (
                      <img
                        src={chip.thumbnailUrl}
                        alt={chip.label}
                        className="w-full h-full object-contain rounded-full"
                      />
                    ) : (
                      <span className="text-xl">{chip.fallbackEmoji}</span>
                    )}
                  </div>
                  <span
                    className={`text-[11px] leading-tight text-center max-w-[74px] line-clamp-2 ${
                      isSelected ? 'font-extrabold text-[#0C831F]' : 'font-semibold text-[#475569]'
                    }`}
                  >
                    {chip.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Scrollable Content */}
      <div className={`flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-6 ${state.totalItems > 0 ? 'pb-24' : 'pb-8'}`}>
        {/* PHASE 1: EMPTY SEARCH -> RECENT SEARCHES + POPULAR + TRENDING */}
        {!localQuery.trim() && (
          <>
            {recentSearches.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-[#0F172A]">Recent searches</h3>
                  <button
                    type="button"
                    onClick={handleClearRecent}
                    className="text-xs font-bold text-[#0C831F] hover:underline"
                  >
                    clear
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {recentSearches.map((entry) => (
                    <button
                      key={entry.query}
                      type="button"
                      onClick={() =>
                        handleCommitSearch(entry.query, entry.thumbnailUrl, entry.fallbackEmoji)
                      }
                      className="inline-flex items-center gap-2 pl-1.5 pr-3 py-1.5 bg-white border border-[#E2E8F0] hover:border-[#0C831F] rounded-full shadow-2xs active:scale-95 transition-all"
                    >
                      <span className="w-6 h-6 rounded-full bg-[#F8FAFC] flex items-center justify-center overflow-hidden shrink-0">
                        {entry.thumbnailUrl ? (
                          <img
                            src={entry.thumbnailUrl}
                            alt={entry.query}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <span className="text-xs">{entry.fallbackEmoji || '🔍'}</span>
                        )}
                      </span>
                      <span className="text-xs font-bold text-[#0F172A]">{entry.query}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Quick Staple Chips */}
            <section className="space-y-2">
              <h3 className="text-sm font-extrabold text-[#0F172A]">Popular staples</h3>
              <div className="flex flex-wrap gap-2">
                {POPULAR_STAPLE_TERMS.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => handleCommitSearch(term)}
                    className="px-3.5 py-1.5 bg-white hover:bg-[#FFF7ED] border border-[#E2E8F0] hover:border-[#F97316] rounded-full text-xs font-bold text-[#0F172A] active:scale-95 transition-colors"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </section>

            {/* Trending in Store */}
            {trendingGroups.length > 0 && (
              <section className="space-y-2.5">
                <h3 className="text-sm font-extrabold text-[#0F172A]">Popular in store</h3>
                <div className="flex gap-2.5 overflow-x-auto scrollbar-hide pb-1">
                  {trendingGroups.map((group) => {
                    const img = resolveProductImage(group);
                    const sorted = [...group.variants].sort((a, b) => a.sellingPrice - b.sellingPrice);
                    const firstVar = sorted[0];
                    const qty = group.variants.length === 1 ? getItemQuantity(firstVar.id) : 0;

                    return (
                      <div
                        key={group.id}
                        className="w-32 shrink-0 bg-white rounded-xl border border-[#E2E8F0] p-2 flex flex-col justify-between shadow-2xs"
                      >
                        <div>
                          <div className="w-full aspect-square rounded-lg bg-[#F8FAFC] flex items-center justify-center overflow-hidden mb-1.5 p-1">
                            {img.type === 'image' ? (
                              <img src={img.src} alt={group.name} className="w-full h-full object-contain" />
                            ) : (
                              <span className="text-3xl">{img.src}</span>
                            )}
                          </div>
                          <div className="text-[11px] font-bold text-[#0F172A] line-clamp-2 leading-snug">
                            {group.name}
                          </div>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-1">
                          <span className="text-xs font-extrabold text-[#0F172A]">
                            {formatPrice(group.minPrice)}
                          </span>
                          {group.variants.length === 1 && qty > 0 ? (
                            <div className="flex items-center bg-[#0C831F] text-white rounded-lg px-1 h-6 text-[11px] font-bold">
                              <button type="button" onClick={() => decrementItem(firstVar.id)} className="px-1.5">−</button>
                              <span className="px-1">{qty}</span>
                              <button type="button" onClick={() => incrementItem(firstVar.id)} className="px-1.5">+</button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                if (group.variants.length === 1) {
                                  addItem(firstVar);
                                } else {
                                  setVariantModalGroup(group);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-white text-[#0C831F] border border-[#0C831F] hover:bg-[#ECFDF5] text-[10px] font-extrabold"
                            >
                              ADD
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}

        {/* PHASE 2: LIVE TYPING -> INTENT SUGGESTIONS + QUICK CARDS */}
        {localQuery.trim() && !isCommitted && (
          <div className="space-y-5">
            {suggestions.length > 0 && (
              <div className="bg-white rounded-2xl border border-[#E2E8F0] divide-y divide-slate-100 overflow-hidden shadow-2xs">
                {suggestions.map((s) => (
                  <button
                    key={`${s.kind}-${s.label}`}
                    type="button"
                    onClick={() =>
                      handleCommitSearch(s.query, s.thumbnailUrl, s.fallbackEmoji)
                    }
                    className="w-full px-3 py-2.5 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center overflow-hidden shrink-0">
                        {s.thumbnailUrl ? (
                          <img src={s.thumbnailUrl} alt={s.label} className="w-full h-full object-contain p-0.5" />
                        ) : (
                          <span className="text-base">{s.fallbackEmoji}</span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#0F172A] truncate">{s.label}</div>
                        <div className="text-[10px] font-semibold text-[#64748B] uppercase">
                          {s.kind === 'subcategory'
                            ? 'Subcategory'
                            : s.kind === 'category'
                            ? 'Search all'
                            : 'Product'}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-bold text-[#EA580C] shrink-0">See all →</span>
                  </button>
                ))}
              </div>
            )}

            {/* Quick matching cards */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold text-[#64748B] uppercase tracking-wide">
                  Matching Products ({matchedGroups.length})
                </h3>
                {matchedGroups.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleCommitSearch(localQuery)}
                    className="text-xs font-bold text-[#EA580C] hover:underline"
                  >
                    View all results →
                  </button>
                )}
              </div>
              <ProductGrid
                products={matchedGroups.slice(0, 6)}
                onViewCart={() => {
                  onClose();
                  onViewCart();
                }}
              />
            </div>
          </div>
        )}

        {/* PHASE 3: COMMITTED SEARCH RESULTS */}
        {localQuery.trim() && isCommitted && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-[#64748B]">
                Showing {displayedResults.length} result{displayedResults.length !== 1 ? 's' : ''} for &ldquo;{localQuery}&rdquo;
              </p>
              {selectedSubcategory !== '__ALL__' && (
                <button
                  type="button"
                  onClick={() => setSelectedSubcategory('__ALL__')}
                  className="text-xs font-bold text-[#EA580C] hover:underline"
                >
                  Show all
                </button>
              )}
            </div>
            <ProductGrid
              products={displayedResults}
              onViewCart={() => {
                onClose();
                onViewCart();
              }}
            />
          </div>
        )}
      </div>

      {/* Persistent Floating Cart Pill inside Search Overlay */}
      {!variantModalGroup && (
        <FloatingCartPill
          onClick={() => {
            onClose();
            onViewCart();
          }}
        />
      )}
    </div>
  );
}
