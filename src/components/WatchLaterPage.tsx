import React from 'react';
import { ArrowLeft, Bookmark, Trash2 } from 'lucide-react';
import { Movie } from '../types/movie';
import { MovieCard } from './MovieCard';

interface WatchLaterPageProps {
  savedMovies: Movie[];
  watchLaterIds: string[];
  onBack: () => void;
  onSelectMovie: (movie: Movie) => void;
  onToggleWatchLater: (movieId: string) => void;
  onClearAll: () => void;
}

export const WatchLaterPage: React.FC<WatchLaterPageProps> = ({
  savedMovies,
  watchLaterIds,
  onBack,
  onSelectMovie,
  onToggleWatchLater,
  onClearAll,
}) => {
  return (
    <div className="max-w-full mx-auto px-3 sm:px-4 py-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Home"
            className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#1b2436] hover:bg-[#1f293d] border border-white/10 text-[#f8fafc] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <div className="border-l-[3px] border-[#14b8a6] pl-3">
            <h1 className="font-display text-2xl font-bold text-[#f8fafc]">
              Watch later ({savedMovies.length})
            </h1>
            <p className="text-xs text-[#94a3b8]">
              Your saved movies and series stored locally in this browser
            </p>
          </div>
        </div>

        {savedMovies.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1b2436] hover:bg-[#e11d48]/20 border border-white/10 hover:border-[#e11d48]/50 text-xs font-semibold text-[#cbd5e1] hover:text-[#f8fafc] transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear all</span>
          </button>
        )}
      </div>

      {savedMovies.length > 0 ? (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8 gap-2">
          {savedMovies.map((movie) => (
            <MovieCard
              key={movie.id}
              movie={movie}
              isSaved={watchLaterIds.includes(movie.id)}
              onSelect={onSelectMovie}
              onToggleWatchLater={onToggleWatchLater}
              compact
            />
          ))}
        </div>
      ) : (
        <div className="bg-[#1b2436] border border-white/5 rounded-2xl p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-full bg-[#131a29] border border-white/10 flex items-center justify-center mx-auto">
            <Bookmark className="w-6 h-6 text-[#f5b915]" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-[#f8fafc]">
              Your Watch later list is empty
            </h2>
            <p className="text-sm text-[#94a3b8] max-w-md mx-auto">
              Open any movie and click the Save button to keep it here for quick access anytime.
            </p>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="px-5 py-2.5 rounded-full bg-[#f5b915] text-[#0e131f] text-sm font-bold hover:brightness-110 transition-all cursor-pointer"
          >
            Browse Movies
          </button>
        </div>
      )}
    </div>
  );
};
