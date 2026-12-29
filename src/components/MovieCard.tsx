import React from 'react';
import { Film } from 'lucide-react';
import { Movie } from '../types/movie';
import { hasPlayableStreamUrl } from '../utils/catalogLogic';

interface MovieCardProps {
  movie: Movie;
  isSaved?: boolean;
  onSelect: (movie: Movie) => void;
  onToggleWatchLater?: (movieId: string) => void;
  compact?: boolean;
  priority?: boolean;
}

export const MovieCard: React.FC<MovieCardProps> = ({
  movie,
  onSelect,
  compact = false,
  priority = false,
}) => {
  const isHd = movie.quality.toUpperCase() === 'HD';
  const qualityBadgeClass = isHd
    ? 'bg-gradient-to-r from-[#9d174d]/90 to-[#db2777]/90 text-white'
    : 'bg-black/65 backdrop-blur-xs text-white/95 border border-white/10';

  return (
    <article
      className={`group relative rounded-[7px] sm:rounded-lg overflow-hidden bg-[#1a2232] transition-all duration-200 hover:ring-1 hover:ring-white/25 ${
        compact
          ? 'w-full'
          : 'w-[calc((100%-16px)/3.04)] sm:w-[138px] md:w-[140px] lg:w-[142px] shrink-0'
      }`}
    >
      <button
        type="button"
        onClick={() => onSelect(movie)}
        className="block w-full h-full text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#f5b915]"
        aria-label={hasPlayableStreamUrl(movie) ? `Watch ${movie.title}` : `Download ${movie.title}`}
      >
        <div className="relative aspect-[2/2.82] sm:aspect-[2/3] w-full overflow-hidden bg-[#141923]">
          {/* Fallback visual behind img */}
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-br from-[#1b2436] to-[#0f141e] p-2.5 text-center">
            <Film className="w-7 h-7 text-[#94a3b8]/40 mb-1.5" aria-hidden="true" />
            <span className="text-[11px] text-[#94a3b8] line-clamp-2">{movie.title}</span>
          </div>

          <img
            src={movie.posterUrl}
            alt={movie.title}
            width={190}
            height={285}
            loading={priority ? 'eager' : 'lazy'}
            fetchPriority={priority ? 'high' : 'auto'}
            decoding={priority ? 'sync' : 'async'}
            referrerPolicy="no-referrer"
            className="relative z-10 w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />

          {/* Top-left Year Badge */}
          <span className="absolute top-1.5 left-1.5 z-20 px-1.5 py-[2px] rounded-[4px] bg-black/75 text-[#facc15] text-[10px] sm:text-[11px] font-bold leading-tight tabular-nums">
            {movie.year}
          </span>

          {/* Top-right Quality Badge */}
          <span
            className={`absolute top-1.5 right-1.5 z-20 px-1.5 py-[2px] rounded-[4px] text-[10px] sm:text-[11px] font-bold leading-tight tracking-wide ${qualityBadgeClass}`}
          >
            {movie.quality}
          </span>

          {/* Bottom Dark Gradient Overlay + Full-width Title */}
          <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/70 to-transparent pt-8 sm:pt-10 pb-2 px-1.5 sm:px-2">
            <h3 className="text-[10.5px] sm:text-[12px] font-semibold text-white leading-[1.25] sm:leading-[1.3] line-clamp-2">
              {movie.title}
            </h3>
          </div>
        </div>
      </button>
    </article>
  );
};
