'use client';

import { useCart } from '@/context/CartContext';
import { formatPrice } from '@/lib/utils';
import { resolveProductImage } from '@/lib/imageResolver';

interface FloatingCartPillProps {
  onClick: () => void;
  className?: string;
}

export default function FloatingCartPill({ onClick, className = '' }: FloatingCartPillProps) {
  const { state, isMinimumMet, amountToMinimum } = useCart();

  if (state.totalItems <= 0) return null;

  const latestCartItem = state.items[state.items.length - 1];
  const latestCartImg = latestCartItem ? resolveProductImage(latestCartItem.product) : null;

  return (
    <div className={`fixed bottom-4 inset-x-0 flex justify-center px-4 z-30 pointer-events-none ${className}`}>
      <button
        type="button"
        onClick={onClick}
        className="pointer-events-auto bg-[#0C831F] hover:bg-[#076316] text-white rounded-full pl-2 pr-4 py-2 shadow-2xl flex items-center gap-3 active:scale-95 transition-transform border border-[#076316]/40"
      >
        <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center overflow-hidden shrink-0">
          {latestCartImg?.type === 'image' ? (
            <img src={latestCartImg.src} alt="" className="w-full h-full object-contain p-0.5" />
          ) : (
            <span className="text-sm">{latestCartImg?.src || '🛒'}</span>
          )}
        </div>
        <div className="text-left leading-tight">
          <div className="text-xs font-extrabold">View cart</div>
          <div className="text-[10px] text-emerald-100 font-semibold">
            {state.totalItems} Item{state.totalItems > 1 ? 's' : ''} • {formatPrice(state.grandTotal)}
            {!isMinimumMet ? ` (+${formatPrice(amountToMinimum)} min)` : ''}
          </div>
        </div>
        <svg className="w-4 h-4 ml-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 5l7 7-7 7" />
        </svg>
      </button>
    </div>
  );
}
