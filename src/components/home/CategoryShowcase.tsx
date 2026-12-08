'use client';

import { useMemo } from 'react';
import { Product } from '@/types';
import { buildCategoryCollages } from '@/lib/searchDiscoveryUtils';

interface CategoryShowcaseProps {
  products?: Product[];
  selectedCategory?: string | null;
  onCategoryClick: (categoryId: string) => void;
}

export default function CategoryShowcase({
  products = [],
  selectedCategory = null,
  onCategoryClick,
}: CategoryShowcaseProps) {
  const collages = useMemo(() => buildCategoryCollages(products), [products]);

  const hasAnyProducts = collages.some((c) => c.totalGroups > 0);
  const visibleCollages = hasAnyProducts
    ? collages.filter((c) => c.totalGroups > 0)
    : collages;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base sm:text-xl font-extrabold text-[#0F172A]">Shop by Category</h2>
          <p className="text-[11px] sm:text-xs text-[#64748B]">Browse authentic staples &amp; packaged favorites</p>
        </div>
        {selectedCategory && (
          <button
            type="button"
            onClick={() => onCategoryClick('')}
            className="text-xs font-bold text-[#EA580C] hover:underline"
          >
            See all
          </button>
        )}
      </div>

      {/* 2x2 Collage Grid */}
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5 sm:gap-3">
        {visibleCollages.map((cat) => {
          const isSelected = selectedCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => onCategoryClick(cat.id)}
              className={`flex flex-col items-center p-1.5 sm:p-2 rounded-xl sm:rounded-2xl border transition-all active:scale-[0.97] group bg-white ${
                isSelected
                  ? 'border-[#0C831F] ring-2 ring-[#0C831F]/25 shadow-sm'
                  : 'border-[#E2E8F0] hover:border-[#0C831F]/40 hover:shadow-sm'
              }`}
            >
              {/* 2x2 Collage Container */}
              <div className="relative w-full aspect-square rounded-lg sm:rounded-xl bg-[#F1F5F9] p-1 sm:p-1.5 mb-2.5 overflow-visible">
                {cat.tiles.length > 0 ? (
                  <div className="grid grid-cols-2 grid-rows-2 gap-1 w-full h-full">
                    {[0, 1, 2, 3].map((slot) => {
                      const tile = cat.tiles[slot];
                      return (
                        <div
                          key={slot}
                          className="rounded-md bg-white border border-[#E2E8F0]/70 flex items-center justify-center overflow-hidden p-0.5"
                        >
                          {tile ? (
                            tile.thumbnailUrl ? (
                              <img
                                src={tile.thumbnailUrl}
                                alt={tile.name}
                                loading="lazy"
                                className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300"
                              />
                            ) : (
                              <span className="text-sm sm:text-base leading-none">{tile.fallbackEmoji}</span>
                            )
                          ) : (
                            <span className="text-xs opacity-30">{cat.icon}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-2xl sm:text-3xl">
                    {cat.icon}
                  </div>
                )}

                {/* Overlapping Count Pill */}
                {cat.totalGroups > 0 && (
                  <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap bg-white border border-[#E2E8F0] shadow-xs px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-bold text-[#0F172A]">
                    {cat.extraCount > 0 ? `+${cat.extraCount} more` : `${cat.totalGroups} item${cat.totalGroups > 1 ? 's' : ''}`}
                  </span>
                )}
              </div>

              {/* Category Name */}
              <span className="text-[11px] sm:text-xs font-bold text-[#0F172A] text-center leading-tight line-clamp-2 pt-0.5 px-0.5">
                {cat.name}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
