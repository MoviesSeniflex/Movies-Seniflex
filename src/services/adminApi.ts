import { HomepageSectionConfig, Actor, Movie } from '../types/movie';
import {
  ActivityLogItem,
  AdItem,
  AdminAccountItem,
  AdminHomepageSection,
  AdminMovieItem,
  AdminMoviesResponse,
  AdminRole,
  AdsAnalyticsResponse,
  AdminUserItem,
  AnalyticsData,
  AuthStatusResponse,
  BlockedIpItem,
  CategoryItem,
  DashboardData,
  GenreItem,
  MovieFormPayload,
  NotificationItem,
  ReportItem,
  ReviewItem,
  SiteSettings,
  UserHistoryEntry,
  UserInfoOverview,
  VideoProbeResponse,
  VideoSourceItem,
  VisitorProfileDetail,
  VisitorsListResponse,
  WatchHistoryLogItem,
} from '../types/admin';

// Store session Bearer token strictly in memory (never in localStorage or sessionStorage)
let inMemoryToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function getAdminToken(): string | null {
  return inMemoryToken;
}

export function setAdminToken(token: string | null): void {
  inMemoryToken = token;
}

export function setOnUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorizedCallback = handler;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  withAuth = false
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (withAuth && inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const response = await fetch(path, {
    cache: 'no-store',
    ...options,
    headers,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (withAuth && response.status === 401 && path !== '/api/admin/auth/status') {
      inMemoryToken = null;
      onUnauthorizedCallback?.();
    }
    const message =
      typeof payload?.error === 'string'
        ? payload.error
        : `Request failed with status ${response.status}`;
    throw new ApiError(message, response.status);
  }
  return payload as T;
}

export interface PublicCatalogResponse {
  movies: Movie[];
  actors: Actor[];
  categories: Array<{ id: string; name: string; slug: string; description: string; sortOrder: number }>;
  genres: Array<{ id: string; name: string; slug: string; description: string }>;
  homepageSections?: HomepageSectionConfig[];
  ads?: AdItem[];
  settings: SiteSettings;
  version?: number;
  updatedAt?: number;
}

export const publicApi = {
  fetchCatalog: () =>
    apiRequest<PublicCatalogResponse>(`/api/catalog?_t=${Date.now()}`, { cache: 'no-store' }),
  fetchCatalogVersion: () =>
    apiRequest<{ version: number; updatedAt: number }>(`/api/catalog/version?_t=${Date.now()}`, {
      cache: 'no-store',
    }),
  fetchReviews: (movieId: string) =>
    apiRequest<{
      reviews: Array<{
        id: string;
        authorName: string;
        rating: number;
        comment: string;
        createdAt: string;
      }>;
    }>(`/api/public/reviews/${encodeURIComponent(movieId)}`),
  submitReview: (body: {
    movieId: string;
    authorName: string;
    rating: number;
    comment: string;
  }) =>
    apiRequest<{ id: string; ok: boolean }>('/api/public/reviews', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  recordWatchEvent: (body: {
    movieId: string;
    durationMinutes?: number;
    progressPercent?: number;
    deviceType?: string;
  }) =>
    apiRequest<{ ok: boolean }>('/api/public/watch-event', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  submitReport: (body: {
    movieId: string;
    movieTitle: string;
    issues: string[];
    reason?: string;
    details?: string;
    email?: string;
  }) =>
    apiRequest<{ id: string; ok: boolean }>('/api/public/reports', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  submitContentRequest: (body: {
    title: string;
    language?: string;
    year?: string;
    details?: string;
    email?: string;
  }) =>
    apiRequest<{ id: string; ok: boolean }>('/api/public/content-requests', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};

export const adminApi = {
  getAuthStatus: () => apiRequest<AuthStatusResponse>('/api/admin/auth/status', {}, true),
  setupSuperAdmin: (body: { name: string; email: string; password: string }) =>
    apiRequest<{ token: string; admin: AuthStatusResponse['admin'] }>('/api/admin/auth/setup', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  login: (body: { email: string; password: string }) =>
    apiRequest<{ token: string; admin: AuthStatusResponse['admin'] }>('/api/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  loginWithGoogle: (idToken: string) =>
    apiRequest<{ token: string; admin: AuthStatusResponse['admin'] }>('/api/admin/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    }),
  logout: () => apiRequest<{ ok: boolean }>('/api/admin/auth/logout', { method: 'POST' }, true),

  getDashboard: () => apiRequest<DashboardData>('/api/admin/dashboard', {}, true),

  getMovies: (params: {
    search?: string;
    category?: string;
    language?: string;
    year?: string;
    status?: string;
    linkStatus?: string;
    section?: string;
    page?: number;
    pageSize?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params.search) sp.set('search', params.search);
    if (params.category) sp.set('category', params.category);
    if (params.language) sp.set('language', params.language);
    if (params.year) sp.set('year', params.year);
    if (params.status) sp.set('status', params.status);
    if (params.linkStatus) sp.set('linkStatus', params.linkStatus);
    if (params.section) sp.set('section', params.section);
    if (params.page) sp.set('page', String(params.page));
    if (params.pageSize) sp.set('pageSize', String(params.pageSize));
    return apiRequest<AdminMoviesResponse>(`/api/admin/movies?${sp.toString()}`, {}, true);
  },
  createMovie: (payload: MovieFormPayload) =>
    apiRequest<{ id: string; slug: string; ok: boolean; movie?: AdminMovieItem }>(
      '/api/admin/movies',
      { method: 'POST', body: JSON.stringify(payload) },
      true
    ),
  updateMovie: (id: string, payload: Partial<MovieFormPayload>) =>
    apiRequest<{
      id: string;
      ok: boolean;
      movie?: AdminMovieItem;
      syncedIds?: string[];
      syncedMovies?: AdminMovieItem[];
      syncedDuplicateCount?: number;
    }>(
      `/api/admin/movies/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      true
    ),
  deleteMovie: (id: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/movies/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      true
    ),
  bulkMovies: (ids: string[], action: 'publish' | 'draft' | 'delete') =>
    apiRequest<{ ok: boolean; count: number }>(
      '/api/admin/movies/bulk',
      { method: 'POST', body: JSON.stringify({ ids, action }) },
      true
    ),
  deleteMoviesByScope: (body: {
    scope: 'all' | 'section';
    sectionId?: string;
    dryRun?: boolean;
  }) =>
    apiRequest<{ ok: boolean; count: number; ids: string[]; sectionTitle?: string }>(
      '/api/admin/movies/delete-scope',
      { method: 'POST', body: JSON.stringify(body) },
      true
    ),
  lookupMovieMetadata: (movies: Array<{ id: string; title: string; year: number }>) =>
    apiRequest<{
      results: Array<{
        id: string;
        found: boolean;
        matchedTitle: string;
        releasedDate: string;
        duration: string;
        imdbRating: string;
        director: string;
        country: string;
        cast: string;
        genres: string[];
        description: string;
        languageLabel: string;
        posterUrl?: string;
        sources: Array<{ url: string; title?: string }>;
      }>;
      errors: Array<{ id: string; error: string }>;
    }>(
      '/api/admin/movies/lookup-metadata',
      { method: 'POST', body: JSON.stringify({ movies }) },
      true
    ),
  bulkImportMovies: (payload: {
    defaultPublishStatus: 'draft' | 'published';
    defaultLanguage: string;
    defaultSections: string[];
    movies: Array<{
      title: string;
      year: number;
      quality: 'HD' | 'HD-CAM' | 'CAM';
      releasedDate: string;
      duration: string;
      imdbRating: string;
      director: string;
      country: string;
      cast: string;
      genres: string[];
      description: string;
      languageLabel: string;
      posterUrl: string;
    }>;
  }) =>
    apiRequest<{ ok: boolean; count: number; ids: string[]; movies?: AdminMovieItem[] }>(
      '/api/admin/movies/bulk-import',
      { method: 'POST', body: JSON.stringify(payload) },
      true
    ),

  getCategories: () => apiRequest<{ categories: CategoryItem[] }>('/api/admin/categories', {}, true),
  createCategory: (body: { name: string; description: string; sortOrder?: number }) =>
    apiRequest<{ id: string }>(
      '/api/admin/categories',
      { method: 'POST', body: JSON.stringify(body) },
      true
    ),
  updateCategory: (id: string, body: { name: string; description: string; isActive: boolean }) =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/categories/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(body) },
      true
    ),
  deleteCategory: (id: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/categories/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      true
    ),

  getGenres: () => apiRequest<{ genres: GenreItem[] }>('/api/admin/genres', {}, true),
  createGenre: (body: { name: string; description: string }) =>
    apiRequest<{ id: string }>(
      '/api/admin/genres',
      { method: 'POST', body: JSON.stringify(body) },
      true
    ),
  updateGenre: (id: string, body: { name: string; description: string; isActive: boolean }) =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/genres/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(body) },
      true
    ),
  deleteGenre: (id: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/genres/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      true
    ),

  getVideos: (params?: { search?: string; status?: string }) => {
    const sp = new URLSearchParams();
    if (params?.search) sp.set('search', params.search);
    if (params?.status) sp.set('status', params.status);
    return apiRequest<{
      videos: VideoSourceItem[];
      movieOptions: Array<{ id: string; title: string }>;
    }>(`/api/admin/videos?${sp.toString()}`, {}, true);
  },
  createVideo: (body: {
    movieId: string;
    sourceName: string;
    mp4Url: string;
    hlsUrl: string;
    quality: string;
    subtitleUrl: string;
    downloadUrl: string;
    provider: string;
    status: string;
    isPrimary: boolean;
  }) =>
    apiRequest<{
      id: string;
      ok: boolean;
      syncedIds?: string[];
      syncedMovies?: AdminMovieItem[];
      syncedDuplicateCount?: number;
    }>(
      '/api/admin/videos',
      { method: 'POST', body: JSON.stringify(body) },
      true
    ),
  updateVideo: (
    id: string,
    body: Partial<{
      sourceName: string;
      mp4Url: string;
      hlsUrl: string;
      quality: string;
      subtitleUrl: string;
      downloadUrl: string;
      provider: string;
      status: string;
      isPrimary: boolean;
    }>
  ) =>
    apiRequest<{
      ok: boolean;
      syncedIds?: string[];
      syncedMovies?: AdminMovieItem[];
      syncedDuplicateCount?: number;
    }>(
      `/api/admin/videos/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(body) },
      true
    ),
  deleteVideo: (id: string) =>
    apiRequest<{
      ok: boolean;
      syncedIds?: string[];
      syncedMovies?: AdminMovieItem[];
      syncedDuplicateCount?: number;
    }>(
      `/api/admin/videos/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      true
    ),
  probeVideo: (url: string, videoId?: string) =>
    apiRequest<VideoProbeResponse>(
      '/api/admin/videos/probe',
      { method: 'POST', body: JSON.stringify({ url, videoId }) },
      true
    ),
  scanVideos: () =>
    apiRequest<{ checked: number; active: number; broken: number }>(
      '/api/admin/videos/scan',
      { method: 'POST' },
      true
    ),

  getUsers: (params?: { search?: string; status?: string }) => {
    const sp = new URLSearchParams();
    if (params?.search) sp.set('search', params.search);
    if (params?.status) sp.set('status', params.status);
    return apiRequest<{ users: AdminUserItem[] }>(`/api/admin/users?${sp.toString()}`, {}, true);
  },
  updateUserStatus: (id: string, status: 'active' | 'blocked') =>
    apiRequest<{ ok: boolean; status: string }>(
      `/api/admin/users/${encodeURIComponent(id)}/status`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      true
    ),
  getUserHistory: (id: string) =>
    apiRequest<{ user: AdminUserItem; history: UserHistoryEntry[] }>(
      `/api/admin/users/${encodeURIComponent(id)}/history`,
      {},
      true
    ),
  deleteUser: (id: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/users/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      true
    ),

  getComments: (status?: string) =>
    apiRequest<{ comments: ReviewItem[] }>(
      `/api/admin/comments${status ? `?status=${encodeURIComponent(status)}` : ''}`,
      {},
      true
    ),
  updateCommentStatus: (id: string, status: 'approved' | 'pending' | 'hidden') =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/comments/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      true
    ),
  deleteComment: (id: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/comments/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      true
    ),

  getWatchHistory: () =>
    apiRequest<{ history: WatchHistoryLogItem[] }>('/api/admin/watch-history', {}, true),
  deleteWatchHistory: (id: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/watch-history/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      true
    ),

  getReports: (status?: string, search?: string) => {
    const sp = new URLSearchParams();
    if (status) sp.set('status', status);
    if (search) sp.set('search', search);
    const qs = sp.toString();
    return apiRequest<{ reports: ReportItem[] }>(
      `/api/admin/reports${qs ? `?${qs}` : ''}`,
      {},
      true
    );
  },
  updateReportStatus: (id: string, status: 'open' | 'resolved' | 'dismissed') =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/reports/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify({ status }) },
      true
    ),
  deleteReport: (id: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/reports/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      true
    ),

  getNotifications: () =>
    apiRequest<{ notifications: NotificationItem[] }>('/api/admin/notifications', {}, true),
  markNotificationRead: (id: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/notifications/${encodeURIComponent(id)}`,
      { method: 'PATCH' },
      true
    ),
  deleteNotification: (id: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/notifications/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      true
    ),
  markAllNotificationsRead: () =>
    apiRequest<{ ok: boolean }>('/api/admin/notifications/read-all', { method: 'POST' }, true),

  getAnalytics: () => apiRequest<AnalyticsData>('/api/admin/analytics', {}, true),

  getAdmins: () => apiRequest<{ admins: AdminAccountItem[] }>('/api/admin/admins', {}, true),
  createAdmin: (body: { name: string; email: string; password: string; role: AdminRole }) =>
    apiRequest<{ id: string; ok: boolean }>(
      '/api/admin/admins',
      { method: 'POST', body: JSON.stringify(body) },
      true
    ),
  updateAdmin: (id: string, body: { role?: AdminRole; status?: 'active' | 'disabled' }) =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/admins/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(body) },
      true
    ),
  deleteAdmin: (id: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/admins/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      true
    ),

  getActivityLogs: () =>
    apiRequest<{ logs: ActivityLogItem[] }>('/api/admin/activity-logs', {}, true),

  getSettings: () => apiRequest<{ settings: SiteSettings }>('/api/admin/settings', {}, true),
  updateSettings: (settings: Partial<SiteSettings>) =>
    apiRequest<{ settings: SiteSettings; ok: boolean }>(
      '/api/admin/settings',
      { method: 'PUT', body: JSON.stringify({ settings }) },
      true
    ),

  uploadImage: (body: { dataUrl: string; filename: string }) =>
    apiRequest<{ id: string; url: string; mimeType: string; byteSize: number }>(
      '/api/admin/uploads/image',
      { method: 'POST', body: JSON.stringify(body) },
      true
    ),
  deleteUploadedImage: (id: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/admin/uploads/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      true
    ),

  // USER INFO & VISITOR INTELLIGENCE
  getUserInfoOverview: (hideBots = true) =>
    apiRequest<UserInfoOverview>(
      `/api/admin/user-info/overview?hideBots=${hideBots ? '1' : '0'}`,
      {},
      true
    ),
  getVisitors: (params: {
    search?: string;
    deviceType?: string;
    country?: string;
    dateFrom?: string;
    dateTo?: string;
    hideBots?: boolean;
    riskFilter?: string;
    visitorType?: string;
    page?: number;
    pageSize?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params.search) sp.set('search', params.search);
    if (params.deviceType) sp.set('deviceType', params.deviceType);
    if (params.country) sp.set('country', params.country);
    if (params.dateFrom) sp.set('dateFrom', params.dateFrom);
    if (params.dateTo) sp.set('dateTo', params.dateTo);
    sp.set('hideBots', params.hideBots === false ? '0' : '1');
    if (params.riskFilter) sp.set('riskFilter', params.riskFilter);
    if (params.visitorType) sp.set('visitorType', params.visitorType);
    if (params.page) sp.set('page', String(params.page));
    if (params.pageSize) sp.set('pageSize', String(params.pageSize));
    return apiRequest<VisitorsListResponse>(`/api/admin/user-info/visitors?${sp.toString()}`, {}, true);
  },
  getVisitorProfile: (id: string) =>
    apiRequest<VisitorProfileDetail>(`/api/admin/user-info/visitors/${encodeURIComponent(id)}`, {}, true),
  deleteVisitor: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/user-info/visitors/${encodeURIComponent(id)}`, { method: 'DELETE' }, true),
  getVisitorDownloads: () =>
    apiRequest<{ items: Array<Record<string, unknown>> }>('/api/admin/user-info/downloads', {}, true),
  getVisitorShares: () =>
    apiRequest<{ shares: Array<Record<string, unknown>>; referrals: Array<Record<string, unknown>> }>(
      '/api/admin/user-info/shares',
      {},
      true
    ),
  getCaptureEvents: () =>
    apiRequest<{ items: Array<Record<string, unknown>> }>('/api/admin/user-info/capture-events', {}, true),
  exportVisitorsCsv: async (hideBots = true) => {
    const headers = new Headers();
    if (inMemoryToken) headers.set('Authorization', `Bearer ${inMemoryToken}`);
    const resp = await fetch(`/api/admin/user-info/export.csv?hideBots=${hideBots ? '1' : '0'}`, {
      headers,
      cache: 'no-store',
    });
    if (!resp.ok) throw new Error('Unable to export CSV.');
    return resp.text();
  },

  // IP BLOCKING
  getBlockedIps: () => apiRequest<{ items: BlockedIpItem[] }>('/api/admin/blocked-ips', {}, true),
  blockIp: (ipAddress: string, reason: string) =>
    apiRequest<{ ok: boolean; id: string; ipAddress: string }>(
      '/api/admin/blocked-ips',
      { method: 'POST', body: JSON.stringify({ ipAddress, reason }) },
      true
    ),
  unblockIp: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/blocked-ips/${encodeURIComponent(id)}`, { method: 'DELETE' }, true),

  // CUSTOM HOMEPAGE SECTIONS
  getSections: () => apiRequest<{ sections: AdminHomepageSection[] }>('/api/admin/sections', {}, true),
  createSection: (body: Omit<AdminHomepageSection, 'id' | 'createdAt' | 'updatedAt'>) =>
    apiRequest<{ ok: boolean; id: string }>(
      '/api/admin/sections',
      { method: 'POST', body: JSON.stringify(body) },
      true
    ),
  updateSection: (id: string, body: Partial<AdminHomepageSection>) =>
    apiRequest<{ ok: boolean; id: string }>(
      `/api/admin/sections/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(body) },
      true
    ),
  deleteSection: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/sections/${encodeURIComponent(id)}`, { method: 'DELETE' }, true),

  // ADS MANAGER
  getAds: () => apiRequest<{ ads: AdItem[] }>('/api/admin/ads', {}, true),
  createAd: (body: Omit<AdItem, 'id' | 'createdAt' | 'updatedAt'>) =>
    apiRequest<{ ok: boolean; id: string }>(
      '/api/admin/ads',
      { method: 'POST', body: JSON.stringify(body) },
      true
    ),
  updateAd: (id: string, body: Partial<AdItem>) =>
    apiRequest<{ ok: boolean; id: string }>(
      `/api/admin/ads/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(body) },
      true
    ),
  deleteAd: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/ads/${encodeURIComponent(id)}`, { method: 'DELETE' }, true),
  getAdsAnalytics: (days = 30, hideBots = true) =>
    apiRequest<AdsAnalyticsResponse>(
      `/api/admin/ads/analytics?days=${encodeURIComponent(String(days))}&hideBots=${hideBots ? '1' : '0'}`,
      {},
      true
    ),

  // PERMANENT CLOUD -> LOCAL SQLITE RESTORE
  restoreFromCloud: (payload: {
    movies: Array<Record<string, unknown>>;
    sections: Array<Record<string, unknown>>;
    actors: Array<Record<string, unknown>>;
    categories: Array<Record<string, unknown>>;
    genres: Array<Record<string, unknown>>;
    ads?: Array<Record<string, unknown>>;
    settings: Record<string, string>;
  }) =>
    apiRequest<{
      ok: boolean;
      restored: {
        movies: number;
        sections: number;
        actors: number;
        categories: number;
        genres: number;
        settings: number;
        ads?: number;
      };
    }>(
      '/api/admin/sync/restore-from-cloud',
      { method: 'POST', body: JSON.stringify(payload) },
      true
    ),
};
