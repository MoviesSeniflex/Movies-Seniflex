import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Movie } from '../types/movie';
import { MovieCard } from './MovieCard';

interface MovieSectionRowProps {
  title: string;
  subtitle?: string;
  movies: Movie[];
  watchLaterIds: string[];
  onSelectMovie: (movie: Movie) => void;
  onToggleWatchLater: (movieId: string) => void;
  onViewAll?: () => void;
  priority?: boolean;
  deferRender?: boolean;
}

export const MovieSectionRow: React.FC<MovieSectionRowProps> = ({
  title,
  subtitle,
  movies,
  watchLaterIds,
  onSelectMovie,
  onToggleWatchLater,
  onViewAll,
  priority = false,
  deferRender = false,
}) => {
  const railRef = useRef<HTMLDivElement>(null);

  const scrollRail = (dir: 'left' | 'right') => {
    if (!railRef.current) return;
    const distance = Math.max(railRef.current.clientWidth * 0.78, 360);
    railRef.current.scrollBy({
      left: dir === 'left' ? -distance : distance,
      behavior: 'smooth',
    });
  };

  if (movies.length === 0) return null;

  return (
    <section
      className={`relative ${deferRender ? '[content-visibility:auto] [contain-intrinsic-size:0_320px]' : ''}`}
      aria-label={title}
    >
      {/* Section Header */}
      <div className="flex items-center justify-between gap-2 sm:gap-4 mb-1 sm:mb-1.5">
        <div className="border-l-[3px] border-[#14b8a6] pl-2 sm:pl-2.5">
          <h2 className="font-display text-[14.5px] sm:text-[18px] font-semibold sm:font-bold text-[#f8fafc] leading-tight">
            {title}
          </h2>
          {subtitle && (
            <p className="text-[10.5px] sm:text-[12px] text-[#94a3b8] mt-0.5 leading-tight">
              {subtitle}
            </p>
          )}
        </div>

        {onViewAll && (
          <button
            type="button"
            onClick={onViewAll}
            className="inline-flex items-center gap-0.5 text-[11.5px] sm:text-[13px] font-medium text-[#e2e8f0] hover:text-[#14b8a6] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#14b8a6] rounded px-1"
          >
            <span>View All</span>
            <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Horizontal Carousel with Left/Right Arrows */}
      <div className="relative group/rail">
        <button
          type="button"
          onClick={() => scrollRail('left')}
          aria-label={`Scroll ${title} left`}
          className="hidden sm:flex items-center justify-center w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 text-white shadow-lg absolute left-2 top-1/2 -translate-y-1/2 z-30 opacity-0 group-hover/rail:opacity-100 focus-visible:opacity-100 transition-all cursor-pointer"
        >
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
        </button>

        <div
          ref={railRef}
          className="flex gap-2 overflow-x-auto no-scrollbar -mx-2.5 px-2.5 sm:mx-0 sm:px-0 pb-0.5 scroll-smooth"
        >
          {movies.map((movie, idx) => (
            <MovieCard
              key={movie.id}
              movie={movie}
              isSaved={watchLaterIds.includes(movie.id)}
              onSelect={onSelectMovie}
              onToggleWatchLater={onToggleWatchLater}
              priority={priority && idx < 7}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => scrollRail('right')}
          aria-label={`Scroll ${title} right`}
          className="hidden sm:flex items-center justify-center w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 text-white shadow-lg absolute right-2 top-1/2 -translate-y-1/2 z-30 opacity-95 hover:opacity-100 transition-all cursor-pointer"
        >
          <ChevronRight className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
};
