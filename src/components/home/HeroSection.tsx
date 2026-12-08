import { storeConfig } from '@/config/store';
import { generateWhatsAppLink } from '@/lib/whatsappService';

interface HeroSectionProps {
  onShopNow: () => void;
}

export default function HeroSection({ onShopNow }: HeroSectionProps) {
  const whatsappLink = generateWhatsAppLink(
    storeConfig.whatsappNumber,
    `Hello ${storeConfig.name}, I want to order groceries.`
  );

  return (
    <section className="relative rounded-2xl bg-white p-4 sm:p-6 md:p-8 border border-[#E2E8F0] shadow-xs overflow-hidden">
      {/* Subtle Saffron & Emerald ambient accents */}
      <div className="absolute -right-12 -top-12 w-48 h-48 rounded-full bg-[#FFF7ED] pointer-events-none hidden sm:block" />
      <div className="absolute right-8 bottom-0 w-28 h-28 rounded-full bg-[#ECFDF5] pointer-events-none hidden sm:block" />

      <div className="relative z-10 max-w-2xl space-y-3 sm:space-y-4">
        {/* Trust Badge */}
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF7ED] border border-[#FED7AA] text-[10px] sm:text-xs font-bold text-[#EA580C]">
          <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-[#0C831F]" />
          <span>Local Store Delivery • Fresh Daily Stocks</span>
        </div>

        {/* Store Name */}
        <h1 className="text-xl sm:text-3xl md:text-4xl font-extrabold text-[#0F172A] tracking-tight leading-tight">
          {storeConfig.name}
        </h1>

        {/* Tagline */}
        <p className="text-sm sm:text-base md:text-lg font-medium text-[#475569]">
          &ldquo;{storeConfig.tagline}&rdquo;
        </p>

        {/* 4 Key Highlights - horizontal scroll on mobile, grid on larger */}
        <div className="flex gap-2 overflow-x-auto scrollbar-hide -mx-4 px-4 sm:mx-0 sm:px-0 sm:grid sm:grid-cols-4 sm:gap-2.5 pt-1">
          {storeConfig.features.map((feature, index) => (
            <div key={index} className="bg-[#F8FAFC] rounded-xl p-2.5 sm:p-3 border border-[#E2E8F0] shrink-0 w-[126px] sm:w-auto">
              <div className={`text-xs sm:text-sm mb-0.5 font-extrabold ${
                index % 2 === 0 ? 'text-[#0C831F]' : 'text-[#EA580C]'
              }`}>
                {feature.icon} {feature.title}
              </div>
              <div className="text-[10px] sm:text-[11px] font-bold text-[#0F172A]">{feature.subtitle}</div>
              <div className="text-[9px] sm:text-[10px] text-[#64748B] hidden sm:block">{feature.detail}</div>
            </div>
          ))}
        </div>

        {/* CTAs */}
        <div className="pt-1 flex flex-wrap items-center gap-2.5">
          <button
            onClick={onShopNow}
            className="px-5 py-2.5 sm:py-3 rounded-xl bg-[#0C831F] hover:bg-[#076316] text-white font-extrabold text-xs sm:text-sm shadow-xs transition-transform active:scale-95 flex items-center gap-2"
          >
            <span>Shop Now</span>
            <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M14 5l7 7m0 0l-7 7m7-7H3" />
            </svg>
          </button>
          <a
            href={whatsappLink}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 sm:px-5 py-2.5 sm:py-3 rounded-xl bg-[#F8FAFC] hover:bg-[#ECFDF5] text-[#0C831F] border border-[#0C831F]/30 font-bold text-xs sm:text-sm transition-colors flex items-center gap-1.5 sm:gap-2"
          >
            <svg className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-[#0C831F]" viewBox="0 0 24 24">
              <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981z" />
            </svg>
            <span>WhatsApp Order</span>
          </a>
        </div>
      </div>
    </section>
  );
}
