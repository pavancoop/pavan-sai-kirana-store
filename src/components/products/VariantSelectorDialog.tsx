'use client';

import { ProductGroup } from '@/types';
import { formatPrice } from '@/lib/utils';
import { useCart } from '@/context/CartContext';
import { resolveProductImage } from '@/lib/imageResolver';
import { computeVariantUnitMetrics } from '@/lib/inventoryUtils';
import { useState, useEffect, useRef, useMemo } from 'react';

interface VariantSelectorDialogProps {
  group: ProductGroup;
  initialVariantId?: string;
  onClose: () => void;
  onViewCart?: () => void;
}

export default function VariantSelectorDialog({
  group,
  initialVariantId,
  onClose,
  onViewCart,
}: VariantSelectorDialogProps) {
  const {
    state,
    addItem,
    incrementItem,
    decrementItem,
    getItemQuantity,
    isMinimumMet,
    amountToMinimum,
  } = useCart();
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const carouselRef = useRef<HTMLDivElement>(null);

  const sortedVariants = useMemo(
    () => [...group.variants].sort((a, b) => a.sellingPrice - b.sellingPrice),
    [group.variants]
  );

  const variantUnitMetrics = useMemo(
    () => computeVariantUnitMetrics(sortedVariants),
    [sortedVariants]
  );

  const thisGroupItemsCount = sortedVariants.reduce(
    (sum, v) => sum + getItemQuantity(v.id),
    0
  );
  const otherCartItemsCount = Math.max(0, state.totalItems - thisGroupItemsCount);

  // Auto-scroll images
  useEffect(() => {
    const numImages = group.additionalImages ? group.additionalImages.length + 1 : 1;
    if (numImages <= 1) return;
    
    const interval = setInterval(() => {
      if (carouselRef.current) {
        const { scrollLeft, clientWidth, scrollWidth } = carouselRef.current;
        const nextScrollLeft = scrollLeft + clientWidth;
        if (nextScrollLeft >= scrollWidth - 10) {
          carouselRef.current.scrollTo({ left: 0, behavior: 'smooth' });
        } else {
          carouselRef.current.scrollTo({ left: nextScrollLeft, behavior: 'smooth' });
        }
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [group.additionalImages]);

  // Prevent background scroll when open
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  const resolvedImage = resolveProductImage(group);
  const allImages = [];
  if (resolvedImage.type === 'image') allImages.push(resolvedImage.src);
  if (group.additionalImages) allImages.push(...group.additionalImages);

  const latestCartItem = state.items[state.items.length - 1];
  const latestCartImg = latestCartItem ? resolveProductImage(latestCartItem.product) : null;

  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-xs" onClick={onClose}>
      <div 
        role="dialog"
        aria-modal="true"
        aria-label={group.name}
        className="w-full sm:w-[480px] max-h-[90vh] bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden relative animate-in slide-in-from-bottom-10 sm:zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle bar (mobile) */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 bg-white">
          <div className="w-10 h-1 rounded-full bg-slate-200" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#E2E8F0] relative z-10 bg-white gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center overflow-hidden shrink-0 p-1">
              {resolvedImage.type === 'image' ? (
                <img src={resolvedImage.src} alt={group.name} className="w-full h-full object-contain rounded-lg" />
              ) : (
                <span className="text-2xl">{resolvedImage.src}</span>
              )}
            </div>
            <div className="min-w-0">
              {group.brand && (
                <span className="inline-block text-[10px] font-bold text-[#475569] bg-[#F1F5F9] px-1.5 py-0.5 rounded uppercase tracking-wider mb-0.5">
                  {group.brand}
                </span>
              )}
              <h3 className="font-extrabold text-[#0F172A] text-base sm:text-lg line-clamp-1 leading-tight">{group.name}</h3>
              <p className="text-[11px] font-medium text-[#64748B]">Select pack size</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            aria-label="Close variant selector"
            className="w-8 h-8 flex items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0] shrink-0"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Image Gallery Carousel (only when multiple images exist) */}
        {allImages.length > 1 && (
          <div className="w-full h-40 bg-[#F8FAFC] relative border-b border-[#E2E8F0] flex-shrink-0 overflow-hidden">
            <div 
              ref={carouselRef}
              className="flex w-full h-full transition-transform duration-300 ease-out snap-x snap-mandatory overflow-x-auto scrollbar-hide"
              onScroll={(e) => {
                const scrollLeft = (e.target as HTMLDivElement).scrollLeft;
                const width = (e.target as HTMLDivElement).clientWidth;
                setActiveImageIndex(Math.round(scrollLeft / width));
              }}
            >
              {allImages.map((src, i) => (
                <div key={i} className="w-full h-full flex-shrink-0 snap-center flex items-center justify-center p-3">
                  <img src={src} alt={`${group.name} - ${i + 1}`} className="w-full h-full object-contain" />
                </div>
              ))}
            </div>
            <div className="absolute bottom-2 left-0 right-0 flex justify-center gap-1.5 pointer-events-none">
              {allImages.map((_, i) => (
                <div key={i} className={`h-1.5 rounded-full transition-all duration-300 ${i === activeImageIndex ? 'bg-[#F97316] w-3.5' : 'bg-slate-300 w-1.5'}`} />
              ))}
            </div>
          </div>
        )}

        {/* Pack Size List (Stitch Hybrid Sheet Style) */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 pb-[128px] space-y-2.5 bg-[#F7F8FA]">
          {sortedVariants.map((product) => {
            const quantity = getItemQuantity(product.id);
            const isOutOfStock = product.stockStatus === 'out_of_stock';
            const isHighlighted = initialVariantId === product.id && quantity === 0;
            const weightLabel = `${product.weight}${String(product.weight).toLowerCase().includes(product.unit.toLowerCase()) ? '' : ` ${product.unit}`}`;
            const metric = variantUnitMetrics.get(product.id);

            return (
              <div 
                key={product.id} 
                className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border transition-all bg-white ${
                  quantity > 0
                    ? 'border-2 border-[#0C831F] bg-[#F0FDF4]/60 shadow-xs'
                    : isHighlighted
                    ? 'border border-[#0C831F]/50 shadow-2xs'
                    : 'border-[#E2E8F0] hover:border-[#0C831F]/40'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-[#0F172A] text-sm">{weightLabel}</span>
                    {product.discount > 0 && (
                      <span className="text-[10px] font-extrabold bg-[#F97316] text-white px-2 py-0.5 rounded-full">
                        {product.discount}% OFF
                      </span>
                    )}
                    {metric?.isBestValue && (
                      <span className="text-[10px] font-extrabold bg-[#DCFCE7] text-[#0C831F] px-2 py-0.5 rounded-full">
                        Best Value
                      </span>
                    )}
                    {product.stockStatus === 'low_stock' && (
                      <span className="text-[10px] font-bold bg-[#FFF7ED] text-[#EA580C] px-2 py-0.5 rounded-full">
                        Few Left
                      </span>
                    )}
                  </div>
                  
                  <div className="flex items-baseline gap-2 mt-1 flex-wrap">
                    <span className="font-extrabold text-[#0F172A] text-base">{formatPrice(product.sellingPrice)}</span>
                    {product.mrp > product.sellingPrice && (
                      <span className="text-xs text-[#64748B] line-through">{formatPrice(product.mrp)}</span>
                    )}
                    {metric?.unitRateLabel && (
                      <span className="text-[11px] font-medium text-[#64748B]">({metric.unitRateLabel})</span>
                    )}
                  </div>
                </div>

                <div className="shrink-0">
                  {isOutOfStock ? (
                    <div className="px-4 h-9 flex items-center justify-center bg-[#F1F5F9] text-slate-400 font-bold text-xs rounded-lg border border-[#E2E8F0]">
                      Sold Out
                    </div>
                  ) : quantity === 0 ? (
                    <button
                      type="button"
                      onClick={() => addItem(product)}
                      className="px-5 h-9 bg-white border border-[#0C831F] text-[#0C831F] hover:bg-[#ECFDF5] font-extrabold text-xs rounded-lg transition-colors active:scale-95"
                    >
                      ADD
                    </button>
                  ) : (
                    <div className="h-9 flex items-center bg-[#0C831F] text-white rounded-lg shadow-xs font-extrabold">
                      <button 
                        type="button"
                        onClick={() => decrementItem(product.id)} 
                        className="w-8 h-full flex items-center justify-center hover:bg-black/15 rounded-l-lg transition-colors text-base"
                        aria-label="Decrease"
                      >
                        −
                      </button>
                      <span className="text-xs text-center min-w-[24px] px-1">{quantity}</span>
                      <button 
                        type="button"
                        onClick={() => incrementItem(product.id)} 
                        className="w-8 h-full flex items-center justify-center hover:bg-black/15 rounded-r-lg transition-colors text-base"
                        aria-label="Increase"
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        
        {/* Combined Cart + View Cart Sticky Footer */}
        <div className="absolute bottom-0 left-0 right-0 bg-white border-t border-[#E2E8F0] px-4 pt-2.5 pb-4 shadow-[0_-4px_12px_rgba(15,23,42,0.06)] space-y-2">
          {state.totalItems > 0 ? (
            <>
              <div className="flex items-center justify-between text-[11px] gap-2">
                <span className="font-semibold text-[#0C831F] truncate">
                  {isMinimumMet
                    ? '✓ Free local delivery unlocked'
                    : `Add ${formatPrice(amountToMinimum)} more for free delivery`}
                </span>
                <span className="font-bold text-[#64748B] shrink-0">
                  {otherCartItemsCount > 0 && thisGroupItemsCount > 0
                    ? `${thisGroupItemsCount} here + ${otherCartItemsCount} in cart`
                    : otherCartItemsCount > 0
                    ? `${otherCartItemsCount} already in cart`
                    : 'Min ₹200'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#F1F5F9] text-[#0F172A] font-bold text-xs shrink-0 active:scale-95 transition-all"
                >
                  Done
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (onViewCart) onViewCart();
                  }}
                  className="flex-1 py-2.5 px-3 rounded-xl font-extrabold text-xs sm:text-sm flex items-center justify-between gap-2 bg-[#0C831F] hover:bg-[#076316] text-white shadow-sm transition-all active:scale-[0.99]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-7 h-7 rounded-full bg-white flex items-center justify-center overflow-hidden shrink-0">
                      {latestCartImg?.type === 'image' ? (
                        <img src={latestCartImg.src} alt="" className="w-full h-full object-contain p-0.5" />
                      ) : (
                        <span className="text-xs">{latestCartImg?.src || '🛒'}</span>
                      )}
                    </span>
                    <div className="text-left leading-tight truncate">
                      <div className="text-xs font-extrabold">View cart</div>
                      <div className="text-[10px] text-emerald-100 font-semibold">
                        {state.totalItems} Item{state.totalItems > 1 ? 's' : ''} • {formatPrice(state.grandTotal)}
                      </div>
                    </div>
                  </div>
                  <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 5l7 7-7 7" />
                  </svg>
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="w-full py-3 px-4 rounded-xl font-extrabold text-sm flex items-center justify-center bg-[#0F172A] hover:bg-slate-800 text-white transition-all"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
