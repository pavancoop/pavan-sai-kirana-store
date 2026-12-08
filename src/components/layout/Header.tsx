'use client';

import { useCart } from '@/context/CartContext';
import { storeConfig } from '@/config/store';
import { formatPrice, groupProductsByName } from '@/lib/utils';
import { resolveProductImage } from '@/lib/imageResolver';
import {
  clearRecentSearches,
  loadRecentSearches,
  RecentSearchEntry,
  saveRecentSearch,
} from '@/lib/searchDiscoveryUtils';
import { Product, ProductGroup } from '@/types';
import { useState, useRef, useEffect, useMemo } from 'react';
import Link from 'next/link';
import VariantSelectorDialog from '@/components/products/VariantSelectorDialog';

const ROTATING_PLACEHOLDERS = [
  'Search "oil"',
  'Search "atta"',
  'Search "rice"',
  'Search "dal"',
  'Search "tea"',
];

interface HeaderProps {
  onCartClick: () => void;
  onSearchChange: (query: string) => void;
  searchQuery: string;
  products?: Product[];
  onOpenMobileSearch?: () => void;
}

export default function Header({
  onCartClick,
  onSearchChange,
  searchQuery,
  products = [],
  onOpenMobileSearch,
}: HeaderProps) {
  const { state, addItem, decrementItem, getItemQuantity } = useCart();
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedGroup, setSelectedGroup] = useState<ProductGroup | null>(null); // For variant dialog
  const [recentSearches, setRecentSearches] = useState<RecentSearchEntry[]>([]);
  const [placeholderIdx, setPlaceholderIdx] = useState(0);
  const searchRefDesktop = useRef<HTMLDivElement>(null);
  const searchRefMobile = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const interval = setInterval(() => {
      setPlaceholderIdx((i) => (i + 1) % ROTATING_PLACEHOLDERS.length);
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (searchRefDesktop.current && !searchRefDesktop.current.contains(event.target as Node) &&
          searchRefMobile.current && !searchRefMobile.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const searchResults = useMemo(() => {
    if (searchQuery.trim() === '') return [];
    
    // First group all products
    const grouped = groupProductsByName(products);
    
    // Then filter groups based on search query
    const query = searchQuery.toLowerCase().trim();
    return grouped.filter(g => {
      // Check if group name matches
      if (g.name.toLowerCase().includes(query)) return true;
      // Or if any variant's keywords match
      return g.variants.some(v => 
        v.searchKeywords && v.searchKeywords.some(k => k.toLowerCase().includes(query))
      );
    }).slice(0, 10); // Show top 10 groups
  }, [searchQuery, products]);

  return (
    <>
      {selectedGroup && (
        <VariantSelectorDialog 
          group={selectedGroup} 
          initialVariantId={(() => {
            const sorted = [...selectedGroup.variants].sort((a: Product, b: Product) => a.sellingPrice - b.sellingPrice);
            return sorted[0].id;
          })()}
          onClose={() => setSelectedGroup(null)} 
          onViewCart={() => {
            setSelectedGroup(null);
            onCartClick();
          }}
        />
      )}
      {/* Top Announcement Bar */}
      <div className="bg-[#F8FAFC] text-[#0F172A] text-[10px] sm:text-xs font-semibold py-1.5 px-3 sm:px-4 border-b border-[#E2E8F0]">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-1.5 sm:gap-2 overflow-hidden whitespace-nowrap">
            <span className="inline-flex items-center justify-center w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-[#0C831F] animate-pulse shrink-0" />
            <span className="font-bold text-[#0C831F]">⚡ 30 Min Delivery</span>
            <span className="truncate hidden sm:inline text-[#475569]">• Local Kirana Store • Min. Order ₹200</span>
            <span className="truncate sm:hidden text-[#475569]">• Min ₹200</span>
          </div>
          <div className="hidden md:flex items-center gap-4 text-xs font-bold text-[#475569]">
            <span className="text-[#EA580C]">No Eggs or Fresh Produce Sold</span>
            <a
              href={`https://wa.me/${storeConfig.whatsappNumber}`}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline text-[#0C831F]"
            >
              Direct WhatsApp: Support Active
            </a>
          </div>
        </div>
      </div>

      {/* Main Pure White Header */}
      <header className="sticky top-0 z-40 bg-white border-b border-[#E2E8F0] shadow-2xs">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 md:h-[72px] flex items-center justify-between gap-2 sm:gap-3 md:gap-8">
          {/* Store Brand / Logo */}
          <Link href="/" className="flex items-center gap-2.5 sm:gap-3 shrink-0 group">
            <div className="w-9 h-9 sm:w-10 sm:h-10 md:w-11 md:h-11 rounded-xl bg-[#F97316] flex items-center justify-center text-white shadow-xs group-hover:scale-105 transition-transform">
              <svg className="w-5 h-5 sm:w-5 sm:h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
              </svg>
            </div>
            <div className="flex flex-col">
              <span className="font-extrabold text-sm sm:text-base md:text-lg tracking-tight text-[#0F172A] leading-tight">PAVAN SAI KIRANA</span>
              <span className="text-[10px] sm:text-[11px] font-bold tracking-wide text-[#EA580C] uppercase">General Store • 30m Delivery</span>
            </div>
          </Link>

          {/* Desktop Search Bar */}
          <div ref={searchRefDesktop} className="hidden md:flex flex-1 max-w-xl relative">
            <div className="relative w-full">
              <svg className="absolute left-4 top-3 w-4 h-4 text-[#64748B]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <input
                type="text"
                placeholder="Search 'pesara pappu', 'rice', 'dal', 'oil', 'biscuit'..."
                value={searchQuery}
                onFocus={() => {
                  setRecentSearches(loadRecentSearches());
                  setShowDropdown(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchQuery.trim()) {
                    const top = searchResults[0];
                    const img = top ? resolveProductImage(top) : null;
                    const next = saveRecentSearch({
                      query: searchQuery.trim(),
                      thumbnailUrl: img?.type === 'image' ? img.src : undefined,
                      fallbackEmoji: img?.type === 'emoji' ? img.src : '🔍',
                    });
                    setRecentSearches(next);
                    setShowDropdown(false);
                  }
                }}
                onChange={(e) => {
                  onSearchChange(e.target.value);
                  setShowDropdown(true);
                }}
                className="w-full bg-[#F1F5F9] border border-[#E2E8F0] rounded-xl py-2.5 pl-11 pr-10 text-sm text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0C831F] focus:border-transparent transition-all"
              />
              {searchQuery && (
                <button
                  onClick={() => { onSearchChange(''); setShowDropdown(false); }}
                  className="absolute right-3.5 top-2.5 bg-slate-200 text-slate-600 rounded-full p-1 hover:bg-slate-300"
                >
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              )}

              {/* Desktop Recent Searches Dropdown (when empty) */}
              {showDropdown && !searchQuery.trim() && recentSearches.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-2 bg-white rounded-xl shadow-xl border border-[#E2E8F0] p-3 z-50 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[#0F172A]">Recent searches</span>
                    <button
                      type="button"
                      onClick={() => setRecentSearches(clearRecentSearches())}
                      className="text-[11px] font-bold text-[#0C831F] hover:underline"
                    >
                      clear
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {recentSearches.map((entry) => (
                      <button
                        key={entry.query}
                        type="button"
                        onClick={() => {
                          onSearchChange(entry.query);
                          setRecentSearches(saveRecentSearch(entry));
                          setShowDropdown(false);
                        }}
                        className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 bg-[#F8FAFC] border border-[#E2E8F0] hover:border-[#0C831F] rounded-full text-xs font-bold text-[#0F172A]"
                      >
                        <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center overflow-hidden">
                          {entry.thumbnailUrl ? (
                            <img src={entry.thumbnailUrl} alt={entry.query} className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-[11px]">{entry.fallbackEmoji || '🔍'}</span>
                          )}
                        </span>
                        <span>{entry.query}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Autocomplete Dropdown */}
              {showDropdown && searchResults.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-2 bg-white rounded-xl shadow-xl border border-[#E2E8F0] overflow-hidden z-50">
                  {searchResults.map((group) => {
                    const resolvedImg = resolveProductImage(group);
                    return (
                      <div key={group.id} className="flex items-center justify-between p-3 border-b border-slate-100 last:border-0 hover:bg-[#F8FAFC] transition-colors">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg flex items-center justify-center text-xl shrink-0 overflow-hidden">
                            {resolvedImg.type === 'image' ? <img src={resolvedImg.src} alt="" className="w-full h-full object-contain p-0.5 rounded-lg" /> : resolvedImg.src}
                          </div>
                          <div>
                            <p className="text-sm font-bold text-[#0F172A] line-clamp-1">{group.name}</p>
                            <p className="text-xs text-[#64748B]">
                              {group.variants.length > 1 ? `${group.variants.length} Options` : `${group.variants[0].weight}${String(group.variants[0].weight).toLowerCase().includes(group.variants[0].unit.toLowerCase()) ? '' : ` ${group.variants[0].unit}`}`} • {group.variants.length > 1 ? `Starts at ${formatPrice(group.minPrice)}` : formatPrice(group.minPrice)}
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0 ml-2">
                          {group.variants.length === 1 && getItemQuantity(group.variants[0].id) > 0 ? (
                            <div className="flex items-center bg-[#0C831F] text-white rounded-lg overflow-hidden shadow-xs h-7">
                              <button onClick={() => decrementItem(group.variants[0].id)} className="px-2 font-bold hover:bg-black/15 h-full">−</button>
                              <span className="px-2 text-xs font-extrabold h-full flex items-center">{getItemQuantity(group.variants[0].id)}</span>
                              <button onClick={() => addItem(group.variants[0])} className="px-2 font-bold hover:bg-black/15 h-full">+</button>
                            </div>
                          ) : (
                            <button
                              onClick={() => {
                                if (searchQuery.trim()) {
                                  setRecentSearches(
                                    saveRecentSearch({
                                      query: searchQuery.trim(),
                                      thumbnailUrl: resolvedImg.type === 'image' ? resolvedImg.src : undefined,
                                      fallbackEmoji: resolvedImg.type === 'emoji' ? resolvedImg.src : '🔍',
                                    })
                                  );
                                }
                                if (group.variants.length === 1) {
                                  addItem(group.variants[0]);
                                } else {
                                  setSelectedGroup(group);
                                  setShowDropdown(false);
                                }
                              }}
                              className="px-3 py-1 bg-white text-[#0C831F] font-extrabold text-xs rounded-lg hover:bg-[#ECFDF5] transition-colors border border-[#0C831F]"
                            >
                              ADD
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Header Actions */}
          <div className="flex items-center gap-2 md:gap-3">
            {/* WhatsApp Button (Desktop) */}
            <a
              href={`https://wa.me/${storeConfig.whatsappNumber}?text=${encodeURIComponent(`Hello ${storeConfig.name}, I have an inquiry regarding grocery order.`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] text-[#0C831F] text-xs font-bold hover:bg-[#ECFDF5] transition-colors"
            >
              <svg className="w-4 h-4 fill-[#0C831F]" viewBox="0 0 24 24">
                <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981z" />
              </svg>
              <span>Order on WhatsApp</span>
            </a>

            {/* Unified Emerald Cart Button */}
            <button
              onClick={onCartClick}
              className="relative flex items-center gap-1.5 sm:gap-2 bg-[#0C831F] hover:bg-[#076316] text-white px-3 sm:px-4 py-2 sm:py-2.5 rounded-xl font-bold text-xs sm:text-sm shadow-xs active:scale-95 transition-all"
              aria-label="View Shopping Cart"
            >
              <div className="relative">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 100 4 2 2 0 000-4z" />
                </svg>
                {state.totalItems > 0 && (
                  <span className="absolute -top-2 -right-2 bg-[#F97316] text-white text-[10px] font-extrabold w-4 h-4 rounded-full flex items-center justify-center border-2 border-white">
                    {state.totalItems}
                  </span>
                )}
              </div>
              <span className="hidden sm:inline text-xs font-extrabold">
                {state.totalItems > 0 ? `${state.totalItems} • ${formatPrice(state.grandTotal)}` : 'Cart'}
              </span>
            </button>
          </div>
        </div>

        {/* Mobile Search Bar - Opens Full Mobile Search Overlay when provided */}
        <div ref={searchRefMobile} className="md:hidden px-3 pb-2.5 pt-1 bg-white relative">
          {onOpenMobileSearch ? (
            <div className="relative w-full flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenMobileSearch}
                className="flex-1 bg-[#F1F5F9] border border-[#E2E8F0] rounded-xl py-2.5 pl-9 pr-4 text-left text-[13px] text-[#64748B] relative active:scale-[0.99] transition-transform"
              >
                <svg className="absolute left-3 top-3 w-4 h-4 text-[#64748B]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                </svg>
                <span className="truncate block">
                  {searchQuery ? searchQuery : `${ROTATING_PLACEHOLDERS[placeholderIdx]} • Tap to search`}
                </span>
              </button>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  className="px-2.5 py-2 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] text-xs font-bold text-[#475569]"
                >
                  Clear
                </button>
              )}
            </div>
          ) : (
            <div className="relative w-full">
            <svg className="absolute left-3 top-2.5 w-4 h-4 text-[#64748B]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input
              type="text"
              placeholder="Search groceries (e.g. pappu, rice, oil)..."
              value={searchQuery}
              onFocus={() => setShowDropdown(true)}
              onChange={(e) => {
                onSearchChange(e.target.value);
                setShowDropdown(true);
              }}
              className="w-full bg-[#F1F5F9] border border-[#E2E8F0] rounded-xl py-2 pl-9 pr-8 text-[13px] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0C831F]"
            />
            {searchQuery && (
              <button
                onClick={() => { onSearchChange(''); setShowDropdown(false); }}
                className="absolute right-3 top-2.5 bg-slate-200 text-slate-600 rounded-full p-0.5"
              >
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            )}
            
            {/* Mobile Autocomplete Dropdown */}
            {showDropdown && searchResults.length > 0 && (
              <div className="absolute top-full left-0 right-0 mt-1 bg-white rounded-xl shadow-2xl border border-[#E2E8F0] overflow-hidden z-50 mx-3 max-h-[60vh] overflow-y-auto">
                {searchResults.map((group) => {
                  return (
                    <div key={group.id} className="flex items-center justify-between p-2.5 border-b border-slate-100 last:border-0 hover:bg-[#F8FAFC]">
                      <div className="flex items-center gap-2.5 overflow-hidden">
                        <div className="w-10 h-10 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg flex items-center justify-center text-xl shrink-0">
                          {group.image ? <img src={group.image} alt="" className="w-full h-full object-contain p-0.5 rounded-lg" /> : '🛒'}
                        </div>
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold text-[#0F172A] truncate">{group.name}</p>
                          <p className="text-[11px] text-[#64748B]">
                            {group.variants.length > 1 ? `${group.variants.length} Options` : `${group.variants[0].weight}${String(group.variants[0].weight).toLowerCase().includes(group.variants[0].unit.toLowerCase()) ? '' : ` ${group.variants[0].unit}`}`} • {group.variants.length > 1 ? `Starts at ${formatPrice(group.minPrice)}` : formatPrice(group.minPrice)}
                          </p>
                        </div>
                      </div>
                      <div className="shrink-0 ml-2">
                        {group.variants.length === 1 && getItemQuantity(group.variants[0].id) > 0 ? (
                          <div className="flex items-center bg-[#0C831F] text-white rounded-lg overflow-hidden shadow-xs h-7">
                            <button onClick={() => decrementItem(group.variants[0].id)} className="px-2 font-bold hover:bg-black/15 h-full">−</button>
                            <span className="px-1.5 text-[11px] font-extrabold h-full flex items-center">{getItemQuantity(group.variants[0].id)}</span>
                            <button onClick={() => addItem(group.variants[0])} className="px-2 font-bold hover:bg-black/15 h-full">+</button>
                          </div>
                        ) : (
                          <button
                            onClick={() => {
                              if (group.variants.length === 1) {
                                addItem(group.variants[0]);
                              } else {
                                setSelectedGroup(group);
                                setShowDropdown(false);
                              }
                            }}
                            className="px-2.5 py-1 bg-white text-[#0C831F] font-extrabold text-[11px] rounded-lg hover:bg-[#ECFDF5] border border-[#0C831F]"
                          >
                            ADD
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            </div>
          )}
        </div>
      </header>
    </>
  );
}
