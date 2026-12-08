'use client';

import { ProductGroup, Product } from '@/types';
import { useCart } from '@/context/CartContext';
import { formatPrice } from '@/lib/utils';
import { useState, useMemo } from 'react';
import VariantSelectorDialog from './VariantSelectorDialog';
import { resolveProductImage } from '@/lib/imageResolver';

interface ProductCardProps {
  product: ProductGroup; // Passed a ProductGroup now
  onViewCart?: () => void;
}

export default function ProductCard({ product: group, onViewCart }: ProductCardProps) {
  const { state, addItem, incrementItem, decrementItem, getItemQuantity } = useCart();
  const [showVariantModal, setShowVariantModal] = useState(false);

  const hasMultipleVariants = group.variants.length > 1;
  
  // Sort variants by selling price to find the cheapest one (usually lowest weight)
  const sortedVariants = useMemo(() => {
    return [...group.variants].sort((a, b) => a.sellingPrice - b.sellingPrice);
  }, [group.variants]);

  const [selectedVariant, setSelectedVariant] = useState<Product>(sortedVariants[0]);

  const selectedQuantity = getItemQuantity(selectedVariant.id);

  // Consider it out of stock only if ALL variants are out of stock
  const isOutOfStock = group.variants.every(v => v.stockStatus === 'out_of_stock');
  const isLowStock = selectedVariant.stockStatus === 'low_stock';
  const isVariantOutOfStock = selectedVariant.stockStatus === 'out_of_stock';

  const handleAddClick = () => {
    const shouldOpenPopupWithSelected = hasMultipleVariants && state.totalItems > 0;
    addItem(selectedVariant);
    if (shouldOpenPopupWithSelected) {
      setShowVariantModal(true);
    }
  };

  const resolvedImage = resolveProductImage(group);

  return (
    <>
      <div
        onClick={() => setShowVariantModal(true)}
        className={`bg-white rounded-xl sm:rounded-2xl border border-[#E2E8F0] shadow-xs hover:shadow-md transition-all p-2.5 sm:p-3.5 flex flex-col justify-between relative group cursor-pointer ${isOutOfStock ? 'opacity-60' : ''}`}
      >
        {/* Saffron Discount Pill */}
        {selectedVariant.discount > 0 && (
          <div className="absolute top-2.5 left-2.5 bg-[#F97316] text-white text-[10px] font-extrabold px-1.5 py-0.5 rounded-md shadow-xs z-10">
            {selectedVariant.discount}% OFF
          </div>
        )}

        {/* Out of Stock Badge */}
        {isVariantOutOfStock && !isOutOfStock && (
          <div className="absolute top-2.5 right-2.5 bg-red-600 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-md z-10">
            Sold Out
          </div>
        )}
        {isOutOfStock && (
          <div className="absolute top-2.5 right-2.5 bg-red-600 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-md z-10">
            Out of Stock
          </div>
        )}

        {/* Product Visual / Studio Container */}
        <div className="w-full aspect-[4/3] sm:aspect-square max-h-28 sm:max-h-36 rounded-xl bg-[#F8FAFC] flex items-center justify-center overflow-hidden mb-2 sm:mb-2.5 border border-[#E2E8F0]/70 select-none relative p-1.5">
          {resolvedImage.type === 'image' ? (
            <>
              <img 
                src={resolvedImage.src} 
                alt={group.name} 
                className={`w-full h-full object-contain rounded-lg transition-all duration-500 ${group.additionalImages && group.additionalImages.length > 0 ? 'group-hover:opacity-0' : 'group-hover:scale-105'}`} 
                loading="lazy" 
              />
              {group.additionalImages && group.additionalImages.length > 0 && (
                <img 
                  src={group.additionalImages[0]} 
                  alt={`${group.name} alternate`} 
                  className="w-full h-full object-contain rounded-lg transition-all duration-500 absolute inset-0 p-1.5 opacity-0 group-hover:opacity-100 group-hover:scale-105" 
                  loading="lazy" 
                />
              )}
            </>
          ) : (
            <span className="text-3xl sm:text-5xl opacity-90 transition-transform group-hover:scale-110 duration-300">{resolvedImage.src}</span>
          )}
        </div>

        {/* Product Content */}
        <div className="space-y-1 flex-1">
          {/* Weight Variant Chips */}
          <div className="flex flex-wrap items-center gap-1 pb-0.5">
            {hasMultipleVariants ? (
              sortedVariants.map((variant) => {
                const isSelected = selectedVariant.id === variant.id;
                const variantQty = getItemQuantity(variant.id);
                const formattedWeight = `${variant.weight}${String(variant.weight).toLowerCase().includes(variant.unit.toLowerCase()) ? '' : ` ${variant.unit}`}`;
                return (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedVariant(variant);
                    }}
                    className={`rounded-md px-1.5 py-0.5 text-[11px] inline-flex items-center gap-1 transition-colors ${
                      isSelected
                        ? 'border border-[#0C831F] bg-[#ECFDF5] text-[#0C831F] font-bold'
                        : variantQty > 0
                        ? 'border border-[#0C831F]/40 bg-[#F0FDF4] text-[#0C831F] font-semibold'
                        : 'border border-[#E2E8F0] bg-[#F1F5F9] hover:border-[#0C831F]/40 text-[#475569] font-semibold'
                    }`}
                  >
                    <span>{formattedWeight}</span>
                    {!isSelected && variantQty > 0 && (
                      <span className="bg-[#0C831F] text-white text-[9px] font-extrabold px-1 rounded-full leading-tight">
                        {variantQty}
                      </span>
                    )}
                  </button>
                );
              })
            ) : (
              <div className="border border-[#E2E8F0] bg-[#F1F5F9] text-[#475569] font-semibold rounded-md px-1.5 py-0.5 text-[11px]">
                {`${selectedVariant.weight}${String(selectedVariant.weight).toLowerCase().includes(selectedVariant.unit.toLowerCase()) ? '' : ` ${selectedVariant.unit}`}`}
              </div>
            )}
          </div>

          {/* Product Name */}
          <h4 className="text-xs sm:text-sm font-bold text-[#0F172A] leading-snug line-clamp-2" title={group.name}>
            {group.name}
          </h4>

          {/* Brand */}
          <div className="text-[10px] sm:text-[11px] font-semibold tracking-wide text-[#64748B] uppercase line-clamp-1">
            {group.brand || 'Local Store'}
          </div>
        </div>

        {/* Price & Emerald Add Button Row */}
        <div className="mt-2 sm:mt-3 pt-2 border-t border-[#F1F5F9] flex items-end justify-between gap-1.5 sm:gap-2">
          <div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-sm sm:text-base font-extrabold text-[#0F172A] leading-none">
                {formatPrice(selectedVariant.sellingPrice)}
              </span>
              {selectedVariant.mrp > selectedVariant.sellingPrice && (
                <span className="text-[11px] text-[#64748B] line-through">
                  {formatPrice(selectedVariant.mrp)}
                </span>
              )}
            </div>
            {!isOutOfStock && (
              <div className={`text-[10px] font-bold mt-1 ${isLowStock ? 'text-[#EA580C]' : 'text-[#0C831F]'}`}>
                {isLowStock ? 'Few Left' : (isVariantOutOfStock ? '' : 'In Stock')}
              </div>
            )}
          </div>

          {/* Emerald Add to Cart CTA / Quantity Stepper */}
          <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
            {isOutOfStock || isVariantOutOfStock ? (
              <button
                type="button"
                disabled
                className="h-8 sm:h-9 min-w-[64px] sm:min-w-[74px] px-2.5 sm:px-3 rounded-lg bg-[#F1F5F9] text-slate-400 font-bold text-[11px] sm:text-xs cursor-not-allowed border border-[#E2E8F0]"
              >
                Sold Out
              </button>
            ) : selectedQuantity > 0 ? (
              <div className="h-8 sm:h-9 flex items-center bg-[#0C831F] text-white rounded-lg shadow-xs px-1 font-bold text-xs">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    decrementItem(selectedVariant.id);
                  }}
                  className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-black/15 active:scale-90 text-sm font-black"
                  aria-label="Decrease quantity"
                >
                  −
                </button>
                <span className="px-1.5 font-extrabold text-xs sm:text-sm min-w-[18px] text-center">
                  {selectedQuantity}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    incrementItem(selectedVariant.id);
                  }}
                  className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-black/15 active:scale-90 text-sm font-black"
                  aria-label="Increase quantity"
                >
                  +
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleAddClick();
                }}
                className="h-8 sm:h-9 min-w-[64px] sm:min-w-[74px] px-3 rounded-lg font-extrabold text-xs transition-all flex items-center justify-center leading-none active:scale-95 border bg-white text-[#0C831F] border-[#0C831F] hover:bg-[#ECFDF5]"
              >
                ADD
              </button>
            )}
          </div>
        </div>
      </div>

      {showVariantModal && (
        <VariantSelectorDialog
          group={group}
          initialVariantId={selectedVariant.id}
          onClose={() => setShowVariantModal(false)}
          onViewCart={onViewCart}
        />
      )}
    </>
  );
}
