'use client';

import { useCart } from '@/context/CartContext';
import { formatPrice } from '@/lib/utils';
import { storeConfig } from '@/config/store';
import { resolveProductImage } from '@/lib/imageResolver';
import { formatVariantWeight } from '@/lib/inventoryUtils';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onCheckout: () => void;
}

export default function CartDrawer({ isOpen, onClose, onCheckout }: CartDrawerProps) {
  const { state, incrementItem, decrementItem, removeItem, clearCart, isMinimumMet, amountToMinimum } = useCart();

  if (!isOpen) return null;

  const totalMrpSavings = state.items.reduce((sum, item) => {
    const unitSave = Math.max(0, (item.product.mrp || 0) - item.product.sellingPrice);
    return sum + unitSave * item.quantity;
  }, 0);

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-xs" onClick={onClose} />

      {/* Drawer Panel */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Your Cart"
        className="fixed right-0 top-0 bottom-0 w-full max-w-md bg-[#F7F8FA] z-[70] shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="p-4 border-b border-[#E2E8F0] flex items-center justify-between bg-white">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#F97316] text-white flex items-center justify-center font-bold text-sm shadow-xs">
              🛒
            </div>
            <div>
              <h3 className="text-base font-extrabold text-[#0F172A]">Your Cart</h3>
              <span className="text-xs font-medium text-[#0C831F]">⚡ Delivery in 30 mins • {state.totalItems} item{state.totalItems !== 1 ? 's' : ''}</span>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-full bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#475569] transition-colors" aria-label="Close Cart">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Delivery / Minimum Order Status Banner */}
        {state.items.length > 0 && (
          isMinimumMet ? (
            <div className="px-4 py-2.5 bg-[#F0FDF4] border-b border-[#BBF7D0] text-xs text-[#0C831F] flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold">
                <span>✓</span>
                <span>Free Local Delivery Unlocked</span>
              </div>
              <span className="font-extrabold bg-[#DCFCE7] px-2 py-0.5 rounded-full text-[10px]">Min {formatPrice(storeConfig.minimumOrderValue)}</span>
            </div>
          ) : (
            <div className="px-4 py-2.5 bg-[#FFF7ED] border-b border-[#FED7AA] text-xs text-[#9A3412] flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold">
                <span>⚡</span>
                <span>Add {formatPrice(amountToMinimum)} more for Free Delivery</span>
              </div>
              <span className="font-extrabold text-[#EA580C] shrink-0">Min {formatPrice(storeConfig.minimumOrderValue)}</span>
            </div>
          )
        )}

        {/* Cart Items */}
        {state.items.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3 bg-white">
            <div className="text-5xl">🛍️</div>
            <h4 className="font-extrabold text-[#0F172A] text-base">Your Kirana Cart is Empty</h4>
            <p className="text-xs text-[#64748B] max-w-xs">Browse lentils, grains, oils, and everyday snacks to build your basket.</p>
            <button onClick={onClose} className="px-6 py-2.5 rounded-xl bg-[#0C831F] hover:bg-[#076316] text-white font-bold text-xs shadow-xs">
              Continue Shopping
            </button>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
            {state.items.map(item => {
              const img = resolveProductImage(item.product);
              return (
                <div key={item.product.id} className="flex gap-3 p-3 bg-white rounded-xl border border-[#E2E8F0] shadow-2xs">
                  <div className="w-14 h-14 bg-[#F8FAFC] rounded-xl flex items-center justify-center text-2xl shrink-0 border border-[#E2E8F0]/80 overflow-hidden p-1">
                    {img.type === 'image' ? (
                      <img src={img.src} alt={item.product.name} className="w-full h-full object-contain rounded-lg" />
                    ) : (
                      <span>{img.src}</span>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-bold text-[#0F172A] line-clamp-1">{item.product.name}</h4>
                    <p className="text-[11px] text-[#64748B]">{formatVariantWeight(item.product)} • {formatPrice(item.product.sellingPrice)} each</p>
                    <div className="flex items-center justify-between mt-2">
                      <div className="flex items-center bg-[#0C831F] text-white rounded-lg shadow-2xs h-7">
                        <button onClick={() => decrementItem(item.product.id)} className="px-2.5 h-full hover:bg-black/15 font-extrabold rounded-l-lg" aria-label="Decrease">−</button>
                        <span className="px-2 text-xs font-extrabold min-w-[1.5rem] text-center">{item.quantity}</span>
                        <button onClick={() => incrementItem(item.product.id)} className="px-2.5 h-full hover:bg-black/15 font-extrabold rounded-r-lg" aria-label="Increase">+</button>
                      </div>
                      <span className="text-sm font-extrabold text-[#0F172A]">{formatPrice(item.product.sellingPrice * item.quantity)}</span>
                    </div>
                  </div>
                  <button onClick={() => removeItem(item.product.id)} className="self-start p-1 text-slate-400 hover:text-red-500 transition-colors" aria-label="Remove">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
                </div>
              );
            })}

            {totalMrpSavings > 0 && (
              <div className="bg-[#FFF7ED] border border-[#FED7AA] rounded-xl px-3.5 py-2.5 flex items-center justify-between text-xs">
                <span className="font-bold text-[#C2410C]">🏷️ You save {formatPrice(totalMrpSavings)} on MRP</span>
                <span className="bg-white border border-[#FED7AA] text-[#EA580C] text-[10px] font-extrabold px-2 py-0.5 rounded-full">Kirana Deal</span>
              </div>
            )}

            {state.items.length > 0 && (
              <button onClick={clearCart} className="w-full text-center text-xs font-semibold text-red-500 hover:text-red-600 py-1.5">Clear Cart</button>
            )}
          </div>
        )}

        {/* Footer */}
        {state.items.length > 0 && (
          <div className="p-4 border-t border-[#E2E8F0] bg-white space-y-3 shadow-[0_-4px_12px_rgba(15,23,42,0.05)]">
            <div className="space-y-1.5 text-xs text-[#475569]">
              <div className="flex justify-between">
                <span>Item Total</span>
                <span className="font-bold text-[#0F172A]">{formatPrice(state.subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span>Delivery Fee (Target 30m)</span>
                <span className="text-[#0C831F] font-extrabold">FREE</span>
              </div>
              <div className="border-t border-dashed border-[#E2E8F0] pt-2 flex justify-between text-sm">
                <span className="font-extrabold text-[#0F172A]">Grand Total</span>
                <span className="font-extrabold text-[#0F172A] text-base">{formatPrice(state.grandTotal)}</span>
              </div>
            </div>

            <button
              onClick={() => { onCheckout(); onClose(); }}
              disabled={!isMinimumMet}
              className={`w-full py-3.5 px-4 rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition-all shadow-sm ${
                isMinimumMet
                  ? 'bg-[#0C831F] hover:bg-[#076316] text-white active:scale-[0.99]'
                  : 'bg-[#E2E8F0] text-slate-400 cursor-not-allowed'
              }`}
            >
              <span>{isMinimumMet ? `Proceed to Checkout • ${formatPrice(state.grandTotal)}` : `Add ${formatPrice(amountToMinimum)} more to checkout`}</span>
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M14 5l7 7m0 0l-7 7m7-7H3" />
              </svg>
            </button>
          </div>
        )}
      </div>
    </>
  );
}
