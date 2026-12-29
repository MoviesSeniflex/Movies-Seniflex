import { Actor, Movie } from '../types/movie';
import { isLegacyDemoMovie } from './catalogLogic';

const KEYS = {
  MOVIES: 'seniflex_movies_v1',
  ACTORS: 'seniflex_actors_v1',
  WATCH_LATER: 'seniflex_watch_later_v1',
};

const EMPTY_MOVIES: Movie[] = [];
const EMPTY_ACTORS: Actor[] = [];

export function loadMovies(): Movie[] {
  try {
    const raw = localStorage.getItem(KEYS.MOVIES);
    if (!raw) return EMPTY_MOVIES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_MOVIES;
    const cleaned = parsed.filter(
      (m: Movie) => m && !isLegacyDemoMovie(m.id, m.posterUrl)
    );
    if (cleaned.length !== parsed.length) {
      saveMovies(cleaned);
    }
    return cleaned;
  } catch {
    return EMPTY_MOVIES;
  }
}

export function saveMovies(movies: Movie[]): void {
  try {
    localStorage.setItem(KEYS.MOVIES, JSON.stringify(movies));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadActors(): Actor[] {
  try {
    const raw = localStorage.getItem(KEYS.ACTORS);
    if (!raw) return EMPTY_ACTORS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : EMPTY_ACTORS;
  } catch {
    return EMPTY_ACTORS;
  }
}

export function saveActors(actors: Actor[]): void {
  try {
    localStorage.setItem(KEYS.ACTORS, JSON.stringify(actors));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadWatchLaterIds(): string[] {
  try {
    const raw = localStorage.getItem(KEYS.WATCH_LATER);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveWatchLaterIds(ids: string[]): void {
  try {
    localStorage.setItem(KEYS.WATCH_LATER, JSON.stringify(ids));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function resetCatalogToDefaults(): { movies: Movie[]; actors: Actor[] } {
  saveMovies(EMPTY_MOVIES);
  saveActors(EMPTY_ACTORS);
  return { movies: EMPTY_MOVIES, actors: EMPTY_ACTORS };
}
