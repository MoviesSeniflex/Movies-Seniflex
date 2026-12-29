import React, { useState } from 'react';
import { BookmarkPlus, Search, ShieldCheck, X } from 'lucide-react';
import { CATEGORY_LIST } from '../types/movie';
import { sanitizeSafeImageSrc } from '../utils/adminLogic';

interface HeaderProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  activeCategory: string | null;
  onCategoryToggle: (category: string) => void;
  onResetHome: () => void;
  onOpenWatchLater: () => void;
  onOpenAdmin: () => void;
  showAdminButton?: boolean;
  watchLaterCount: number;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  siteName?: string;
  siteTagline?: string;
  siteLogo?: string;
  categories?: string[];
  mobileSearchOpen?: boolean;
  onMobileSearchOpenChange?: (open: boolean) => void;
}

export const Header: React.FC<HeaderProps> = ({
  searchQuery,
  onSearchChange,
  activeCategory,
  onCategoryToggle,
  onResetHome,
  onOpenWatchLater,
  onOpenAdmin,
  showAdminButton = false,
  watchLaterCount,
  searchInputRef,
  siteName = 'Movies Seniflex',
  siteTagline = 'Made with love',
  siteLogo = '/assets/logo-sm.jpg',
  categories,
  mobileSearchOpen,
  onMobileSearchOpenChange,
}) => {
  const [internalSearchOpen, setInternalSearchOpen] = useState(false);
  const isMobileSearchOpen =
    mobileSearchOpen !== undefined ? mobileSearchOpen : internalSearchOpen;

  const setMobileSearchOpen = (open: boolean) => {
    if (onMobileSearchOpenChange) {
      onMobileSearchOpenChange(open);
    } else {
      setInternalSearchOpen(open);
    }
  };

  const displayCategories =
    categories !== undefined ? categories : Array.from(CATEGORY_LIST);

  const handleToggleMobileSearch = () => {
    const next = !isMobileSearchOpen;
    setMobileSearchOpen(next);
    if (next) {
      window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
    }
  };

  return (
    <>
      <header className="md:sticky md:top-0 z-40 bg-[#141923]/95 backdrop-blur-md border-b border-white/[0.04]">
        <div className="max-w-full mx-auto px-3 sm:px-4 pt-1.5 pb-1 md:pt-2 md:pb-1.5">
          {/* Top Navbar: compact single row on mobile, wide search row on desktop */}
          <div className="flex items-center justify-between gap-2 md:gap-6">
            {/* Left: Brand Logo & Golden Title */}
            <button
              type="button"
              onClick={onResetHome}
              className="flex items-center gap-2 sm:gap-2.5 text-left group shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5b915] rounded-lg cursor-pointer"
              aria-label={`${siteName} Home`}
            >
              <span className="w-8 h-8 sm:w-11 sm:h-11 rounded-full overflow-hidden bg-black ring-2 ring-[#f5b915]/70 flex items-center justify-center transition-transform duration-200 group-hover:scale-105 shrink-0">
                <img
                  src={sanitizeSafeImageSrc(siteLogo, '/assets/logo-sm.jpg')}
                  alt=""
                  aria-hidden="true"
                  width={44}
                  height={44}
                  decoding="sync"
                  fetchPriority="high"
                  className="w-full h-full object-cover rounded-full"
                />
              </span>
              <span className="flex flex-col leading-tight">
                <span className="font-display text-[15px] sm:text-[22px] font-bold text-[#f5b915] tracking-tight whitespace-nowrap">
                  {siteName}
                </span>
                <span className="text-[9.5px] sm:text-xs text-[#f5b915]/90 font-medium whitespace-nowrap">
                  {siteTagline}
                </span>
              </span>
            </button>

            {/* Right Group */}
            <div className="flex items-center gap-2 sm:gap-4 md:flex-1 md:justify-end">
              {/* Desktop Search Input */}
              <div className="hidden md:flex relative items-center flex-1 max-w-[440px]">
                <Search
                  className="w-4 h-4 text-[#94a3b8] absolute left-3.5 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Search by title, cast, genre and more..."
                  aria-label="Search by title, cast, genre and more"
                  className="w-full bg-[#1a2232] border border-[#384459] focus:border-[#14b8a6] rounded-xl pl-10 pr-9 py-2.5 text-sm text-[#f8fafc] placeholder:text-[#cbd5e1]/80 focus:outline-none transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 p-1 rounded-full text-[#94a3b8] hover:text-[#f8fafc] hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
                {/* Mobile Search Toggle Icon */}
                <button
                  type="button"
                  onClick={handleToggleMobileSearch}
                  aria-label={isMobileSearchOpen ? 'Close search' : 'Search movies'}
                  aria-expanded={isMobileSearchOpen}
                  className="md:hidden inline-flex items-center justify-center w-8 h-8 rounded-lg text-[#f8fafc] hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                >
                  {isMobileSearchOpen ? (
                    <X className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Search className="w-[18px] h-[18px]" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={onOpenWatchLater}
                  className="inline-flex items-center gap-1.5 px-1 sm:px-2 py-1 sm:py-1.5 rounded-lg text-[12.5px] sm:text-[15px] font-medium text-[#f8fafc] hover:text-[#f5b915] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#14b8a6]"
                >
                  <BookmarkPlus className="w-[17px] h-[17px] sm:w-5 sm:h-5 shrink-0" aria-hidden="true" />
                  <span>Watch later</span>
                  {watchLaterCount > 0 && (
                    <span
                      className="inline-flex items-center justify-center min-w-[16px] h-[16px] sm:min-w-[18px] sm:h-[18px] px-1 rounded-full bg-[#f5b915] text-[#0e131f] text-[9.5px] sm:text-[10px] font-bold tabular-nums"
                      data-testid="watch-later-count"
                    >
                      {watchLaterCount}
                    </span>
                  )}
                </button>

                {showAdminButton && (
                  <button
                    type="button"
                    onClick={onOpenAdmin}
                    className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg bg-[#1c2638] hover:bg-[#26334c] border border-white/10 text-[11px] sm:text-xs font-semibold text-[#cbd5e1] hover:text-[#f8fafc] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#14b8a6]"
                    aria-label="Open Admin Panel"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-[#14b8a6]" aria-hidden="true" />
                    <span className="hidden sm:inline">Admin</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Expandable Mobile Search Bar */}
          {(isMobileSearchOpen || Boolean(searchQuery)) && (
            <div className="md:hidden relative flex items-center mt-2">
              <Search
                className="w-3.5 h-3.5 text-[#94a3b8] absolute left-3 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                autoFocus
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search by title, cast, genre and more..."
                aria-label="Search movies"
                className="w-full bg-[#1a2232] border border-[#384459] focus:border-[#14b8a6] rounded-lg pl-9 pr-8 py-2 text-xs text-[#f8fafc] placeholder:text-[#cbd5e1]/80 focus:outline-none transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  className="absolute right-2 p-1 rounded-full text-[#94a3b8] hover:text-[#f8fafc] hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {/* Desktop Category Filter Bar */}
          {displayCategories.length > 0 && (
            <nav
              aria-label="Movie categories"
              className="hidden md:flex mt-1.5 items-center gap-2 overflow-x-auto no-scrollbar py-0.5"
            >
              {displayCategories.map((cat) => {
                const isActive = activeCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => onCategoryToggle(cat)}
                    aria-pressed={isActive}
                    className={`px-4 py-1.5 rounded-lg text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#f5b915] ${
                      isActive
                        ? 'bg-[#364154] text-[#f8fafc] border border-white/15'
                        : 'bg-[#212b3e] text-[#e2e8f0] hover:bg-[#2b3850] hover:text-[#f8fafc] border border-white/[0.04]'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </nav>
          )}
        </div>
      </header>

      {/* Mobile Sticky Category Filter Bar (matches reference scrolled layout) */}
      {displayCategories.length > 0 && (
        <nav
          aria-label="Movie categories"
          className="md:hidden sticky top-0 z-40 bg-[#141923]/95 backdrop-blur-md border-b border-white/[0.04] px-2.5 py-1.5 flex items-center gap-2 overflow-x-auto no-scrollbar"
        >
          {displayCategories.map((cat) => {
            const isActive = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => onCategoryToggle(cat)}
                aria-pressed={isActive}
                className={`px-3.5 py-1 rounded-lg text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#f5b915] ${
                  isActive
                    ? 'bg-[#364154] text-[#f8fafc] border border-white/15'
                    : 'bg-[#212b3e] text-[#e2e8f0] hover:bg-[#2b3850] hover:text-[#f8fafc] border border-white/[0.04]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </nav>
      )}
    </>
  );
};
