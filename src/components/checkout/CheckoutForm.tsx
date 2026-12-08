'use client';

import { useState } from 'react';
import { useCart } from '@/context/CartContext';
import { formatPrice, validateMobileNumber, validatePinCode } from '@/lib/utils';
import { storeConfig } from '@/config/store';
import { CheckoutFormData, FormErrors, Order } from '@/types';
import { createOrder } from '@/lib/orderService';

interface CheckoutFormProps {
  onPlaceOrder: (order: Order) => void;
  onBack: () => void;
}

export default function CheckoutForm({ onPlaceOrder, onBack }: CheckoutFormProps) {
  const { state, isMinimumMet } = useCart();
  const [formData, setFormData] = useState<CheckoutFormData>({
    customerName: '',
    mobileNumber: '',
    address: '',
    pinCode: '',
    deliveryInstructions: '',
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const validate = (): boolean => {
    const newErrors: FormErrors = {};
    if (!formData.customerName.trim()) newErrors.customerName = 'Please enter your name';
    if (!formData.mobileNumber.trim()) newErrors.mobileNumber = 'Please enter your mobile number';
    else if (!validateMobileNumber(formData.mobileNumber)) newErrors.mobileNumber = 'Please enter a valid 10-digit mobile number';
    if (!formData.address.trim()) newErrors.address = 'Please enter your delivery address';
    if (!formData.pinCode.trim()) newErrors.pinCode = 'Please enter your PIN code';
    else if (!validatePinCode(formData.pinCode)) newErrors.pinCode = 'Please enter a valid 6-digit PIN code';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate() || !isMinimumMet || state.items.length === 0) return;

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const order = await createOrder(formData, state.items, {
        subtotal: state.subtotal,
        deliveryCharge: state.deliveryCharge,
        discount: state.discount,
        grandTotal: state.grandTotal,
      });
      
      // Still show the confirmation screen in the background
      onPlaceOrder(order);
      
      // Automatically redirect to WhatsApp!
      const { getWhatsAppUrl } = await import('@/lib/whatsappService');
      const url = getWhatsAppUrl(order);
      window.location.href = url; // No popup blocker issues with direct navigation
      
    } catch (error) {
      console.error('[Checkout] Failed to create order:', error);
      setSubmitError('Something went wrong while placing your order. Please try again.');
      setIsSubmitting(false);
    }
  };

  const handleChange = (field: keyof CheckoutFormData, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    if (errors[field as keyof FormErrors]) setErrors(prev => ({ ...prev, [field]: undefined }));
  };

  const totalMrpSavings = state.items.reduce((sum, item) => {
    const unitSave = Math.max(0, (item.product.mrp || 0) - item.product.sellingPrice);
    return sum + unitSave * item.quantity;
  }, 0);

  return (
    <div className="max-w-lg mx-auto space-y-4">
      <button onClick={onBack} className="flex items-center gap-2 text-sm font-semibold text-[#475569] hover:text-[#0F172A] transition-colors">
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" />
        </svg>
        Back to Shopping
      </button>

      {/* Free Delivery Status Pill */}
      {isMinimumMet && (
        <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl px-4 py-2.5 flex items-center justify-between text-xs">
          <span className="font-bold text-[#0C831F] flex items-center gap-1.5">
            <span>✓</span>
            <span>Free Local Delivery Unlocked</span>
          </span>
          <span className="bg-[#DCFCE7] text-[#0C831F] font-extrabold px-2 py-0.5 rounded-full text-[10px]">
            Min {formatPrice(storeConfig.minimumOrderValue)}
          </span>
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-sm border border-[#E2E8F0] overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-[#E2E8F0] flex items-center gap-3 bg-white">
          <div className="w-9 h-9 rounded-xl bg-[#ECFDF5] text-[#0C831F] border border-[#BBF7D0] flex items-center justify-center font-bold text-sm">📍</div>
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-[#0F172A]">Delivery &amp; Contact Details</h3>
            <p className="text-[11px] font-semibold text-[#0C831F]">⚡ Delivery in 30 mins • Pavan Sai Kirana</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4">
          {/* Name */}
          <div className="space-y-1">
            <label className="block text-xs font-bold text-[#0F172A]">Customer Name <span className="text-red-500">*</span></label>
            <input
              type="text"
              value={formData.customerName}
              onChange={(e) => handleChange('customerName', e.target.value)}
              placeholder="e.g. Ramesh Kumar"
              className={`w-full px-3.5 py-2.5 text-sm border rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0C831F] focus:border-transparent ${errors.customerName ? 'border-red-300 bg-red-50' : 'border-[#E2E8F0]'}`}
            />
            {errors.customerName && <p className="text-xs text-red-500">{errors.customerName}</p>}
          </div>

          {/* Mobile & PIN grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1">
              <label className="block text-xs font-bold text-[#0F172A]">Mobile Number <span className="text-red-500">*</span></label>
              <div className="relative">
                <div className="absolute left-3 top-2.5 text-xs font-bold text-[#64748B]">+91</div>
                <input
                  type="tel"
                  value={formData.mobileNumber}
                  onChange={(e) => handleChange('mobileNumber', e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="10-digit number"
                  maxLength={10}
                  className={`w-full pl-11 pr-3.5 py-2.5 text-sm border rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0C831F] focus:border-transparent font-medium ${errors.mobileNumber ? 'border-red-300 bg-red-50' : 'border-[#E2E8F0]'}`}
                />
              </div>
              {errors.mobileNumber && <p className="text-xs text-red-500">{errors.mobileNumber}</p>}
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-[#0F172A]">PIN Code <span className="text-red-500">*</span></label>
              <input
                type="text"
                value={formData.pinCode}
                onChange={(e) => handleChange('pinCode', e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="e.g. 500081"
                maxLength={6}
                className={`w-full px-3.5 py-2.5 text-sm border rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0C831F] focus:border-transparent ${errors.pinCode ? 'border-red-300 bg-red-50' : 'border-[#E2E8F0]'}`}
              />
              {errors.pinCode && <p className="text-xs text-red-500">{errors.pinCode}</p>}
            </div>
          </div>

          {/* Address */}
          <div className="space-y-1">
            <label className="block text-xs font-bold text-[#0F172A]">Delivery Address <span className="text-red-500">*</span></label>
            <textarea
              value={formData.address}
              onChange={(e) => handleChange('address', e.target.value)}
              placeholder="Flat/House No., Street Name, Landmark (near temple, bakery, etc.)"
              rows={2}
              className={`w-full px-3.5 py-2 text-sm border rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0C831F] focus:border-transparent resize-none ${errors.address ? 'border-red-300 bg-red-50' : 'border-[#E2E8F0]'}`}
            />
            {errors.address && <p className="text-xs text-red-500">{errors.address}</p>}
          </div>

          {/* Delivery Instructions */}
          <div className="space-y-1">
            <label className="block text-xs font-bold text-[#0F172A]">Delivery Note <span className="text-[#64748B] font-normal">(Optional)</span></label>
            <input
              type="text"
              value={formData.deliveryInstructions}
              onChange={(e) => handleChange('deliveryInstructions', e.target.value)}
              placeholder="e.g. Ring the bell, leave at gate"
              className="w-full px-3.5 py-2 text-sm border border-[#E2E8F0] rounded-xl bg-[#F8FAFC] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0C831F] focus:border-transparent"
            />
          </div>

          {/* Bill Summary + MRP Savings */}
          <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5 space-y-2 text-xs">
            <div className="flex justify-between text-[#475569]">
              <span>Item Total ({state.totalItems} item{state.totalItems !== 1 ? 's' : ''})</span>
              <span className="font-bold text-[#0F172A]">{formatPrice(state.subtotal)}</span>
            </div>
            <div className="flex justify-between text-[#475569]">
              <span>Delivery Fee</span>
              <span className="font-extrabold text-[#0C831F]">FREE</span>
            </div>
            {totalMrpSavings > 0 && (
              <div className="flex justify-between text-[#C2410C] font-bold">
                <span>MRP Savings</span>
                <span>−{formatPrice(totalMrpSavings)}</span>
              </div>
            )}
            <div className="border-t border-dashed border-[#CBD5E1] pt-2 flex justify-between text-sm">
              <span className="font-extrabold text-[#0F172A]">Grand Total</span>
              <span className="font-extrabold text-[#0F172A] text-base">{formatPrice(state.grandTotal)}</span>
            </div>
          </div>

          {/* Payment Info */}
          <div className="bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl p-3 text-xs text-[#065F46] space-y-1">
            <div className="font-extrabold flex items-center gap-1.5">
              <span>💳 Pay via UPI QR on Delivery / Now</span>
            </div>
            <p className="text-[11px] text-[#047857]">
              GPay, PhonePe, Paytm accepted once the store checks and packs your items. No advance deducted right now.
            </p>
          </div>

          {/* Error Alert */}
          {submitError && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-800 flex items-start gap-2">
              <span className="text-sm">⚠️</span>
              <div>
                <div className="font-bold">Order Failed</div>
                <p>{submitError}</p>
              </div>
            </div>
          )}

          {/* Submit */}
          <button
            type="submit"
            disabled={isSubmitting || !isMinimumMet || state.items.length === 0}
            className={`w-full py-3.5 rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition-all shadow-sm ${
              isSubmitting || !isMinimumMet
                ? 'bg-[#E2E8F0] text-slate-400 cursor-not-allowed'
                : 'bg-[#0C831F] hover:bg-[#076316] text-white active:scale-[0.99]'
            }`}
          >
            <span>{isSubmitting ? 'Placing Order...' : `Order via WhatsApp • ${formatPrice(state.grandTotal)}`}</span>
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M5 13l4 4L19 7" />
            </svg>
          </button>
        </form>
      </div>
    </div>
  );
}
