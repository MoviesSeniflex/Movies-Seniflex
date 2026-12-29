import React from 'react';
import { ArrowLeft, ChevronRight, Film, Home } from 'lucide-react';
import { Actor, Movie } from '../types/movie';
import { createActorAvatarUri } from '../utils/artwork';
import { MovieCard } from './MovieCard';

interface ActorProfilePageProps {
  actorName: string;
  actorRecord?: Actor;
  movies: Movie[];
  watchLaterIds: string[];
  onBack: () => void;
  onGoHome: () => void;
  onSelectMovie: (movie: Movie) => void;
  onToggleWatchLater: (movieId: string) => void;
}

export const ActorProfilePage: React.FC<ActorProfilePageProps> = ({
  actorName,
  actorRecord,
  movies,
  watchLaterIds,
  onBack,
  onGoHome,
  onSelectMovie,
  onToggleWatchLater,
}) => {
  const avatar =
    actorRecord?.avatarUrl || createActorAvatarUri(actorName, 'bollywood');
  const industryLabel =
    actorRecord?.industry === 'south'
      ? 'South Cinema'
      : actorRecord?.industry === 'bollywood'
      ? 'Bollywood'
      : 'Featured Cast';

  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-6 space-y-8">
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Go back"
          className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#1b2436] hover:bg-[#1f293d] border border-white/10 text-[#f8fafc] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs sm:text-sm text-[#94a3b8]">
          <button
            type="button"
            onClick={onGoHome}
            className="inline-flex items-center gap-1 hover:text-[#f5b915] transition-colors cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Home</span>
          </button>
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Actor</span>
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="text-[#f8fafc] font-semibold">{actorName}</span>
        </nav>
      </div>

      {/* Actor Header Card */}
      <div className="bg-[#1b2436] border border-white/5 rounded-2xl p-6 flex flex-col sm:flex-row items-center sm:items-start gap-6">
        <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full overflow-hidden ring-2 ring-[#f5b915] shrink-0 bg-[#131a29]">
          <img
            src={avatar}
            alt={actorName}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-top"
          />
        </div>
        <div className="text-center sm:text-left space-y-2">
          <p className="text-xs font-bold text-[#14b8a6] uppercase tracking-wider">
            {industryLabel} · {movies.length} {movies.length === 1 ? 'Title' : 'Titles'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#f8fafc]">
            {actorName}
          </h1>
          <p className="text-sm text-[#94a3b8] max-w-2xl leading-relaxed">
            {actorRecord?.bio ||
              `Explore all available releases featuring ${actorName} on Movies Seniflex.`}
          </p>
        </div>
      </div>

      {/* Filmography Grid */}
      <section className="space-y-4">
        <div className="border-l-[3px] border-[#14b8a6] pl-3">
          <h2 className="font-display text-xl font-bold text-[#f8fafc]">
            Movies featuring {actorName}
          </h2>
        </div>

        {movies.length > 0 ? (
          <div className="grid grid-cols-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-4">
            {movies.map((movie) => (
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
          <div className="bg-[#1b2436] border border-white/5 rounded-xl p-10 text-center space-y-3">
            <Film className="w-10 h-10 text-[#94a3b8] mx-auto" aria-hidden="true" />
            <p className="text-sm text-[#94a3b8]">
              No titles currently linked to {actorName}. Add or edit movies in the Admin Panel to link more releases.
            </p>
          </div>
        )}
      </section>
    </div>
  );
};
