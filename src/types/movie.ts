export type QualityBadge = 'HD' | 'HD-CAM' | 'CAM';

export type MovieSectionId =
  | 'recently-added'
  | 'hollywood'
  | 'bollywood'
  | 'south-regional'
  | 'trending';

export type ActorIndustry = 'bollywood' | 'south';

export const CATEGORY_LIST = [
  'New release',
  'Hollywood',
  'Bollywood',
  'South',
  'Trending',
  'Series',
  'Movies',
  'Hindi',
  'Hindi Dubbed',
  'Punjabi',
  'Bengali',
  'Action',
  'Crime',
  'Thriller',
  'Mystery',
  'Romance',
  'Comedy',
  'Horror',
  'Sci-Fi',
  'Adventure',
  'War',
  'Family',
  'Fantasy',
  'Music',
  'History',
  'Animation',
  'Documentary',
] as const;

export type CategoryName = (typeof CATEGORY_LIST)[number];

export interface VideoServers {
  server1: string;
  server2: string;
  server3: string;
}

export interface DownloadLink {
  videoId?: string;
  label: string;
  quality: string;
  url: string;
}

export interface HomepageSectionConfig {
  id: string;
  title: string;
  subtitle?: string;
  ruleType: 'section' | 'category' | 'genre' | 'manual' | 'all-recent' | 'download-only';
  ruleValue: string;
  movieIds?: string[];
  sortOrder: number;
  isActive: boolean;
}

export interface Movie {
  id: string;
  title: string;
  languageLabel: string;
  year: number;
  quality: QualityBadge;
  posterUrl: string;
  backdropPalette?: [string, string, string];
  sections: string[];
  categories: string[];
  genres: string[];
  cast: string[];
  duration: string;
  synopsis: string;
  servers: VideoServers;
  downloadLinks?: DownloadLink[];
  addedAt: number;
  createdAt?: string;
  rating?: number;
  releasedDate?: string;
}

export interface Actor {
  id: string;
  name: string;
  industry: ActorIndustry;
  avatarUrl: string;
  accentColor: string;
  bio: string;
}

export type ActiveView =
  | { type: 'home' }
  | { type: 'watch'; movieId: string; fromSection?: string }
  | { type: 'watch-later' }
  | { type: 'section'; sectionId: string; title: string; subtitle?: string }
  | { type: 'actors-all'; industry: ActorIndustry }
  | { type: 'actor-profile'; actorName: string }
  | { type: 'admin' };
