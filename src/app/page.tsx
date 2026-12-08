'use client';

import { useState, useRef, useEffect, useMemo } from 'react';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import HeroSection from '@/components/home/HeroSection';
import CategoryShowcase from '@/components/home/CategoryShowcase';
import HowItWorks from '@/components/home/HowItWorks';
import PromoSection from '@/components/home/PromoSection';
import ProductGrid from '@/components/products/ProductGrid';
import CategoryFilter from '@/components/products/CategoryFilter';
import CartDrawer from '@/components/cart/CartDrawer';
import CheckoutForm from '@/components/checkout/CheckoutForm';
import OrderConfirmation from '@/components/checkout/OrderConfirmation';
import MobileSearchOverlay from '@/components/search/MobileSearchOverlay';
import FloatingCartPill from '@/components/cart/FloatingCartPill';
import { useProductSearch } from '@/hooks/useProductSearch';
import { useCart } from '@/context/CartContext';
import { Order, Product } from '@/types';
import { getProducts } from '@/lib/productService';
import { extractSubcategoryChips, filterGroupsBySubcategory } from '@/lib/searchDiscoveryUtils';

type PageView = 'home' | 'checkout' | 'confirmation';

export default function Home() {
  const [pageView, setPageView] = useState<PageView>('home');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('__ALL__');
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoadingProducts, setIsLoadingProducts] = useState(true);

  const productsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    async function loadProducts() {
      try {
        const fetchedProducts = await getProducts();
        setProducts(fetchedProducts.filter(p => p.isActive));
      } catch (err) {
        console.error('Failed to load products:', err);
      } finally {
        setIsLoadingProducts(false);
      }
    }
    loadProducts();
  }, []);

  const { results, hasQuery } = useProductSearch(
    products,
    searchQuery,
    selectedCategory
  );

  const catalogSubcategoryChips = useMemo(
    () => (selectedCategory || hasQuery ? extractSubcategoryChips(results) : []),
    [selectedCategory, hasQuery, results]
  );

  const displayedCatalogResults = useMemo(
    () =>
      selectedCategory || hasQuery
        ? filterGroupsBySubcategory(results, selectedSubcategory)
        : results,
    [selectedCategory, hasQuery, results, selectedSubcategory]
  );

  const { clearCart } = useCart();

  const scrollToProducts = () => {
    productsRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleCategoryClick = (categoryId: string) => {
    setSelectedCategory(categoryId || null);
    setSelectedSubcategory('__ALL__');
    if (categoryId) scrollToProducts();
  };

  const handlePlaceOrder = (order: Order) => {
    setConfirmedOrder(order);
    clearCart();
    setPageView('confirmation');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleContinueShopping = () => {
    setConfirmedOrder(null);
    setPageView('home');
    setSearchQuery('');
    setSelectedCategory(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Checkout view
  if (pageView === 'checkout') {
    return (
      <>
        <Header
          onCartClick={() => setIsCartOpen(true)}
          onSearchChange={setSearchQuery}
          searchQuery={searchQuery}
        />
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
          <CheckoutForm
            onPlaceOrder={handlePlaceOrder}
            onBack={() => setPageView('home')}
          />
        </main>
        <CartDrawer
          isOpen={isCartOpen}
          onClose={() => setIsCartOpen(false)}
          onCheckout={() => setPageView('checkout')}
        />
      </>
    );
  }

  // Order confirmation view
  if (pageView === 'confirmation' && confirmedOrder) {
    return (
      <>
        <Header
          onCartClick={() => setIsCartOpen(true)}
          onSearchChange={setSearchQuery}
          searchQuery={searchQuery}
          products={products}
        />
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8">
          <OrderConfirmation
            order={confirmedOrder}
            onContinueShopping={handleContinueShopping}
          />
        </main>
      </>
    );
  }

  // Home / shopping view
  return (
    <>
      <Header
        onCartClick={() => setIsCartOpen(true)}
        onSearchChange={(q) => {
          setSearchQuery(q);
          setSelectedSubcategory('__ALL__');
        }}
        searchQuery={searchQuery}
        products={products}
        onOpenMobileSearch={() => setIsMobileSearchOpen(true)}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-3 sm:py-5 space-y-4 sm:space-y-6 md:space-y-7">
        {/* Quick Category Pill Tabs (Pure White + Emerald/Slate Hybrid) */}
        {!hasQuery && !isLoadingProducts && (
          <div className="bg-white rounded-2xl border border-[#E2E8F0] px-3 py-2.5 shadow-2xs">
            <CategoryFilter
              selectedCategory={selectedCategory}
              onCategoryChange={(cat) => {
                setSelectedCategory(cat);
                setSelectedSubcategory('__ALL__');
                if (cat) scrollToProducts();
              }}
            />
          </div>
        )}

        {/* Hero Section */}
        <HeroSection onShopNow={scrollToProducts} />

        {/* Demo Data Notice */}
        <div className="bg-[#FFF7ED] border border-[#FED7AA] rounded-xl p-2.5 sm:p-3.5 flex items-start gap-2 sm:gap-3 text-[11px] sm:text-sm text-[#9A3412]">
          <span className="text-sm sm:text-base">📢</span>
          <div className="flex-1">
            <span className="font-bold">Demo Mode:</span>{' '}
            <span className="hidden sm:inline">Currently displaying initial demo items (approx. 441 products import-ready). All prices &amp; stocks shown are representative prototype data. No eggs or fresh produce.</span>
            <span className="sm:hidden">Displaying demo items. Prices are representative prototype data.</span>
          </div>
        </div>

        {/* Category Showcase (2x2 Collages) */}
        <CategoryShowcase
          products={products}
          selectedCategory={selectedCategory}
          onCategoryClick={handleCategoryClick}
        />

        {/* Product Catalog */}
        <section id="product-catalog" ref={productsRef} className="space-y-4 pt-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl sm:text-2xl font-extrabold text-[#0F172A]">
                  {hasQuery ? 'Search Results' : selectedCategory ? 'Products' : 'Popular Everyday Staples'}
                </h2>
                {!isLoadingProducts && (
                  <span className="bg-[#FFF7ED] text-[#EA580C] border border-[#FED7AA] text-xs font-extrabold px-2.5 py-0.5 rounded-full">
                    {displayedCatalogResults.length} Product{displayedCatalogResults.length !== 1 ? 's' : ''}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#64748B] mt-0.5">
                {hasQuery ? `Found items for "${searchQuery}"` : 'Everyday quality groceries at local prices'}
              </p>
            </div>
            {selectedCategory && !hasQuery && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory(null);
                  setSelectedSubcategory('__ALL__');
                }}
                className="self-start sm:self-auto text-xs font-bold text-[#EA580C] hover:underline"
              >
                View all products →
              </button>
            )}
          </div>

          {/* Subcategory Visual Chips when category or search active */}
          {catalogSubcategoryChips.length > 0 && (
            <div className="flex items-center gap-2.5 overflow-x-auto scrollbar-hide pb-1">
              {catalogSubcategoryChips.map((chip) => {
                const active = selectedSubcategory === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setSelectedSubcategory(chip.key)}
                    className={`inline-flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-full border shrink-0 text-xs font-bold transition-all ${
                      active
                        ? 'bg-[#ECFDF5] border-[#0C831F] text-[#0C831F] shadow-2xs'
                        : 'bg-white border-[#E2E8F0] text-[#475569] hover:border-[#0C831F]/40'
                    }`}
                  >
                    <span className="w-6 h-6 rounded-full bg-[#F8FAFC] flex items-center justify-center overflow-hidden">
                      {chip.thumbnailUrl ? (
                        <img src={chip.thumbnailUrl} alt={chip.label} className="w-full h-full object-contain p-0.5" />
                      ) : (
                        <span className="text-xs">{chip.fallbackEmoji}</span>
                      )}
                    </span>
                    <span>{chip.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {isLoadingProducts ? (
            <div className="py-20 text-center">
              <div className="w-10 h-10 border-4 border-[#E2E8F0] border-t-[#0C831F] rounded-full animate-spin mx-auto mb-4"></div>
              <p className="text-[#64748B] font-medium">Loading products...</p>
            </div>
          ) : displayedCatalogResults.length > 0 ? (
            <ProductGrid
              products={displayedCatalogResults}
              onViewCart={() => setIsCartOpen(true)}
            />
          ) : (
            <div className="py-20 text-center bg-white rounded-2xl border border-[#E2E8F0] shadow-xs">
              <div className="text-4xl mb-4">🔍</div>
              <h3 className="text-lg font-bold text-[#0F172A] mb-1">No products found</h3>
              <p className="text-sm text-[#64748B] mb-6 max-w-sm mx-auto">
                We couldn&apos;t find any products matching your current search or category filter.
              </p>
              <button
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory(null);
                  setSelectedSubcategory('__ALL__');
                }}
                className="px-6 py-2.5 rounded-xl bg-[#0C831F] text-white font-bold text-sm hover:bg-[#076316] transition-colors"
              >
                Clear all filters
              </button>
            </div>
          )}
        </section>

        {/* How It Works */}
        <HowItWorks />

        {/* WhatsApp Direct Order Section */}
        <PromoSection onShopNow={scrollToProducts} />
      </main>

      <Footer />

      {/* Cart Drawer */}
      <CartDrawer
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        onCheckout={() => {
          setIsCartOpen(false);
          setPageView('checkout');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />

      {/* Mobile Full-Screen Search Overlay */}
      {isMobileSearchOpen && (
        <MobileSearchOverlay
          isOpen={isMobileSearchOpen}
          products={products}
          initialQuery={searchQuery}
          onQueryChange={(q) => {
            setSearchQuery(q);
            setSelectedSubcategory('__ALL__');
          }}
          onClose={() => setIsMobileSearchOpen(false)}
          onViewCart={() => setIsCartOpen(true)}
        />
      )}

      {/* Unified Floating Mobile Cart Pill */}
      {!isCartOpen && !isMobileSearchOpen && (
        <FloatingCartPill className="md:hidden" onClick={() => setIsCartOpen(true)} />
      )}
    </>
  );
}
