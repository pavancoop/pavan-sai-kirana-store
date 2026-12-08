export default function HowItWorks() {
  const steps = [
    { num: '1', title: 'Add to Cart', description: 'Pick dals, rice, oils with clear weights (Min ₹200)' },
    { num: '2', title: 'Address Details', description: 'Quick name, phone number, street & PIN code' },
    { num: '3', title: 'WhatsApp Confirmation', description: 'Store verifies item packing & sends confirmation' },
    { num: '4', title: 'Pay via UPI & Delivery', description: 'Pay via GPay/PhonePe upon packing, delivered in 30m' },
  ];

  return (
    <section className="bg-white rounded-2xl border border-[#E2E8F0] p-5 sm:p-7 space-y-4 shadow-xs">
      <div className="text-center max-w-lg mx-auto">
        <h3 className="text-base sm:text-lg font-extrabold text-[#0F172A]">
          How Ordering Works at Pavan Sai Kirana
        </h3>
        <p className="text-xs text-[#64748B]">
          Simple 4-step process designed for fast delivery and zero hassle
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5 pt-2">
        {steps.map((step) => (
          <div key={step.num} className="flex sm:flex-col items-center sm:text-center gap-3 sm:gap-2 p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
            <div className="w-9 h-9 rounded-full bg-[#FFF7ED] text-[#EA580C] font-extrabold flex items-center justify-center shrink-0 text-sm border border-[#FED7AA]">
              {step.num}
            </div>
            <div>
              <div className="text-xs font-bold text-[#0F172A]">{step.title}</div>
              <div className="text-[11px] text-[#64748B]">{step.description}</div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
