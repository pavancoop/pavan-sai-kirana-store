'use client';

import { categories } from '@/data/categories';

interface CategoryFilterProps {
  selectedCategory: string | null;
  onCategoryChange: (category: string | null) => void;
}

export default function CategoryFilter({ selectedCategory, onCategoryChange }: CategoryFilterProps) {
  return (
    <div className="flex gap-2 overflow-x-auto pb-1.5 scrollbar-hide -mx-3 px-3 sm:mx-0 sm:px-0">
      <button
        onClick={() => onCategoryChange(null)}
        className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 shrink-0 ${
          selectedCategory === null
            ? 'bg-[#0C831F] text-white shadow-xs'
            : 'bg-[#F1F5F9] text-[#475569] hover:text-[#0F172A] hover:bg-[#E2E8F0]/70 border border-[#E2E8F0]'
        }`}
      >
        <span>🏪</span>
        <span>All</span>
      </button>
      {categories
        .filter(c => c.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map(category => (
          <button
            key={category.id}
            onClick={() => onCategoryChange(category.id === selectedCategory ? null : category.id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 shrink-0 ${
              selectedCategory === category.id
                ? 'bg-[#0C831F] text-white shadow-xs'
                : 'bg-[#F1F5F9] text-[#475569] hover:text-[#0F172A] hover:bg-[#E2E8F0]/70 border border-[#E2E8F0]'
            }`}
          >
            <span>{category.icon}</span>
            <span>{category.name}</span>
          </button>
        ))}
    </div>
  );
}
