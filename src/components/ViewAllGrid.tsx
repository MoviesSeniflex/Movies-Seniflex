import React from 'react';
import { ArrowLeft, ChevronRight, Home } from 'lucide-react';
import { Actor, ActorIndustry, Movie } from '../types/movie';
import { ActorCard } from './ActorCard';
import { MovieCard } from './MovieCard';

interface ViewAllSectionProps {
  mode: 'movies';
  title: string;
  subtitle?: string;
  movies: Movie[];
  watchLaterIds: string[];
  onBack: () => void;
  onGoHome: () => void;
  onSelectMovie: (movie: Movie) => void;
  onToggleWatchLater: (movieId: string) => void;
}

interface ViewAllActorsProps {
  mode: 'actors';
  industry: ActorIndustry;
  actors: Actor[];
  onBack: () => void;
  onSelectActor: (actor: Actor) => void;
}

type ViewAllGridProps = ViewAllSectionProps | ViewAllActorsProps;

export const ViewAllGrid: React.FC<ViewAllGridProps> = (props) => {
  if (props.mode === 'actors') {
    const heading =
      props.industry === 'bollywood' ? 'Bollywood Actors' : 'South Actors';

    return (
      <div className="max-w-full mx-auto px-3 sm:px-4 py-5 space-y-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={props.onBack}
            aria-label={`Back from ${heading}`}
            className="inline-flex items-center gap-2 text-lg sm:text-2xl font-display font-bold text-[#f8fafc] hover:text-[#f5b915] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5 sm:w-6 sm:h-6 text-[#14b8a6]" aria-hidden="true" />
            <span>{heading}</span>
          </button>
          <span className="text-xs font-semibold text-[#94a3b8] tabular-nums">
            ({props.actors.length})
          </span>
        </div>

        {/* 8-Column Actor Grid on Desktop */}
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8 gap-3.5 sm:gap-4">
          {props.actors.map((actor) => (
            <ActorCard
              key={actor.id}
              actor={actor}
              onSelect={props.onSelectActor}
              compact
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-full mx-auto px-3 sm:px-4 py-5 space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={props.onBack}
          aria-label="Go back"
          className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#1b2436] hover:bg-[#1f293d] border border-white/10 text-[#f8fafc] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </button>

        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs sm:text-sm text-[#94a3b8]">
          <button
            type="button"
            onClick={props.onGoHome}
            className="inline-flex items-center gap-1 hover:text-[#f5b915] transition-colors cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Home</span>
          </button>
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          <span>section</span>
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="text-[#f8fafc] font-semibold">{props.title}</span>
        </nav>
      </div>

      <div className="border-l-[3px] border-[#14b8a6] pl-3">
        <h1 className="font-display text-2xl font-bold text-[#f8fafc]">
          {props.title}
        </h1>
        {props.subtitle && (
          <p className="text-xs sm:text-sm text-[#94a3b8] mt-0.5">{props.subtitle}</p>
        )}
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8 gap-2">
        {props.movies.map((movie) => (
          <MovieCard
            key={movie.id}
            movie={movie}
            isSaved={props.watchLaterIds.includes(movie.id)}
            onSelect={props.onSelectMovie}
            onToggleWatchLater={props.onToggleWatchLater}
            compact
          />
        ))}
      </div>
    </div>
  );
};
