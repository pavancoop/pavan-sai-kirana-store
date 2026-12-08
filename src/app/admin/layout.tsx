'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { logoutAdmin } from '@/lib/authService';
import AdminAuthProvider from '@/components/admin/AdminAuthProvider';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isLoginPage = pathname === '/admin/login';

  return (
    <AdminAuthProvider>
      <div className="min-h-screen bg-[#F7F8FA] flex flex-col md:flex-row">
        {/* Sidebar (Desktop) / Top Nav (Mobile) - Hidden on Login Page */}
        {!isLoginPage && (
          <aside className="w-full md:w-64 bg-[#0F172A] text-white shrink-0 flex flex-col justify-between border-r border-slate-800">
            <div className="p-4 md:p-5">
              <Link href="/admin/orders" className="flex items-center gap-3 mb-6">
                <div className="w-9 h-9 rounded-xl bg-[#F97316] flex items-center justify-center text-white shadow-xs">
                  <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z" />
                  </svg>
                </div>
                <div>
                  <span className="font-extrabold text-base block leading-tight">Pavan Sai Kirana</span>
                  <span className="text-[11px] font-medium text-slate-400 block">General Store Admin</span>
                </div>
              </Link>

              <nav className="flex md:flex-col gap-1.5 overflow-x-auto md:overflow-visible pb-2 md:pb-0">
                <Link 
                  href="/admin/orders"
                  className={`px-3.5 py-2.5 rounded-xl text-sm font-bold transition-colors whitespace-nowrap flex items-center gap-2.5 ${
                    pathname.includes('/orders')
                      ? 'bg-white/10 text-[#FB923C] border-l-0 md:border-l-[3px] border-[#F97316]'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <span>📦</span>
                  <span>Orders</span>
                </Link>
                <Link 
                  href="/admin/products"
                  className={`px-3.5 py-2.5 rounded-xl text-sm font-bold transition-colors whitespace-nowrap flex items-center gap-2.5 ${
                    pathname.includes('/products')
                      ? 'bg-white/10 text-[#FB923C] border-l-0 md:border-l-[3px] border-[#F97316]'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <span>🏷️</span>
                  <span>Products</span>
                </Link>
                <Link 
                  href="/admin/inventory"
                  className={`px-3.5 py-2.5 rounded-xl text-sm font-bold transition-colors whitespace-nowrap flex items-center gap-2.5 ${
                    pathname.includes('/inventory')
                      ? 'bg-white/10 text-[#FB923C] border-l-0 md:border-l-[3px] border-[#F97316]'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <span>📊</span>
                  <span>Inventory &amp; Sales</span>
                </Link>
                <Link 
                  href="/admin/calculator"
                  className={`px-3.5 py-2.5 rounded-xl text-sm font-bold transition-colors whitespace-nowrap flex items-center gap-2.5 ${
                    pathname.includes('/calculator')
                      ? 'bg-white/10 text-[#FB923C] border-l-0 md:border-l-[3px] border-[#F97316]'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <span>🧮</span>
                  <span>Calculator</span>
                </Link>
                <Link 
                  href="/"
                  className="px-3.5 py-2.5 rounded-xl hover:bg-white/5 text-sm font-bold text-slate-400 hover:text-white transition-colors whitespace-nowrap flex items-center gap-2.5"
                >
                  <span>👀</span>
                  <span>View Storefront</span>
                </Link>
              </nav>
            </div>
            
            <div className="p-4 md:p-5 space-y-2.5">
              <div className="hidden md:flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-white/5 border border-white/10">
                <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white leading-tight">Store Online</div>
                  <div className="text-[10px] text-slate-400 truncate">Syncing POS &amp; Web</div>
                </div>
              </div>
              <button 
                onClick={logoutAdmin}
                className="w-full px-3.5 py-2 rounded-xl hover:bg-red-500/20 text-sm font-bold text-slate-400 hover:text-red-400 transition-colors flex items-center gap-2"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                </svg>
                Sign Out
              </button>
            </div>
          </aside>
        )}

        {/* Main Content */}
        <main className={`flex-1 w-full max-w-7xl mx-auto ${!isLoginPage ? 'p-4 sm:p-6 md:p-8' : ''}`}>
          {children}
        </main>
      </div>
    </AdminAuthProvider>
  );
}
