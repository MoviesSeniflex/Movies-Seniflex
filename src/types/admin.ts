export type AdminRole = 'super_admin' | 'content_manager' | 'moderator';

export type AdminSectionKey =
  | 'dashboard'
  | 'movies'
  | 'add-movie'
  | 'categories'
  | 'genres'
  | 'videos'
  | 'users'
  | 'comments'
  | 'watch-history'
  | 'analytics'
  | 'reports'
  | 'notifications'
  | 'admins'
  | 'settings'
  | 'user-info'
  | 'homepage-sections'
  | 'home-show-first'
  | 'ads';

export interface AdminSessionUser {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  status: 'active' | 'disabled';
  lastLoginAt?: string;
}

export interface AuthStatusResponse {
  needsSetup: boolean;
  authenticated: boolean;
  admin: AdminSessionUser | null;
}

export interface DashboardData {
  live: {
    totalMovies: number;
    publishedMovies: number;
    draftMovies: number;
    realUsers: number;
    liveWatchEvents: number;
    liveWatchMinutes: number;
    brokenVideoLinks: number;
    recentlyAddedMovies: number;
    openReports: number;
    unreadNotifications: number;
  };
  demo: {
    demoUsers: number;
    catalogBaselineViews: number;
    catalogBaselineWatchHours: number;
  };
  growthChart: Array<{
    label: string;
    views: number;
    watchMinutes: number;
    newUsers: number;
    newMovies: number;
    isDemo: number;
  }>;
  popularMovies: Array<{
    id: string;
    title: string;
    posterUrl: string;
    releaseYear: number;
    quality: string;
    viewsCount: number;
    publishStatus: 'published' | 'draft';
  }>;
  recentAdminActivity: Array<{
    id: string;
    actorName: string;
    actorRole: AdminRole;
    action: string;
    targetType: string;
    details: string;
    createdAt: string;
  }>;
  recentUserActivity: Array<{
    id: string;
    viewerLabel: string;
    durationMinutes: number;
    progressPercent: number;
    deviceType: string;
    watchedAt: string;
    isDemo: number;
    movieTitle: string;
  }>;
}

export interface VideoSourceItem {
  id: string;
  movieId?: string;
  movie_id?: string;
  movieTitle?: string;
  posterUrl?: string;
  sourceName: string;
  mp4Url: string;
  hlsUrl: string;
  quality: '360p' | '480p' | '720p' | '1080p';
  subtitleUrl: string;
  downloadUrl: string;
  provider: string;
  status: 'active' | 'broken' | 'checking';
  lastCheckedAt?: string;
  lastError?: string;
  isPrimary: boolean | number;
}

export interface AdminMovieItem {
  id: string;
  title: string;
  originalTitle: string;
  slug: string;
  languageLabel: string;
  releaseYear: number;
  releasedDate: string;
  duration: string;
  country: string;
  director: string;
  quality: 'HD' | 'HD-CAM' | 'CAM';
  posterUrl: string;
  backdropUrl: string;
  imdbRating: number | null;
  description: string;
  sections: string[];
  categories: string[];
  genres: string[];
  cast: string[];
  isFeatured: boolean;
  publishStatus: 'published' | 'draft';
  videoStatus: 'healthy' | 'broken' | 'pending';
  viewsCount: number;
  watchTimeMinutes: number;
  addedAt: number;
  createdAt: string;
  videos: Array<{
    id: string;
    movie_id: string;
    source_name: string;
    mp4_url: string;
    hls_url: string;
    quality: '360p' | '480p' | '720p' | '1080p';
    subtitle_url: string;
    download_url: string;
    provider: string;
    status: 'active' | 'broken' | 'checking';
    is_primary: number;
  }>;
}

export interface AdminMoviesResponse {
  items: AdminMovieItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filterOptions: {
    categories: string[];
    languages: string[];
    years: number[];
  };
}

export interface MovieFormPayload {
  title: string;
  originalTitle: string;
  slug: string;
  posterUrl: string;
  backdropUrl: string;
  releaseYear: number;
  releasedDate: string;
  duration: string;
  genres: string[];
  categories: string[];
  sections: string[];
  languageLabel: string;
  country: string;
  director: string;
  cast: string;
  description: string;
  imdbRating: string;
  quality: 'HD' | 'HD-CAM' | 'CAM';
  isFeatured: boolean;
  publishStatus: 'published' | 'draft';
  mp4Url: string;
  hlsUrl: string;
  subtitleUrl: string;
  downloadUrl: string;
  downloadUrl2?: string;
  downloadUrl3?: string;
  downloadOnly?: boolean;
}

export interface CategoryItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  sortOrder: number;
  isActive: number;
}

export interface GenreItem {
  id: string;
  name: string;
  slug: string;
  description: string;
  isActive: number;
}

export interface VideoProbeResponse {
  ok: boolean;
  status: 'active' | 'broken';
  kind: 'mp4' | 'hls' | 'local' | 'embed' | 'invalid';
  httpStatus?: number;
  contentType?: string;
  contentLength?: number;
  message: string;
}

export interface AdminUserItem {
  id: string;
  name: string;
  email: string;
  avatarColor: string;
  status: 'active' | 'blocked';
  country: string;
  deviceType: string;
  registeredAt: string;
  lastActiveAt: string;
  isDemo: number;
  watchCount: number;
  totalWatchMinutes: number;
}

export interface UserHistoryEntry {
  id: string;
  durationMinutes: number;
  progressPercent: number;
  deviceType: string;
  watchedAt: string;
  movieId: string;
  movieTitle: string;
  posterUrl: string;
}

export interface ReviewItem {
  id: string;
  movieId: string;
  movieTitle: string;
  authorName: string;
  rating: number;
  comment: string;
  status: 'approved' | 'pending' | 'hidden';
  createdAt: string;
  isDemo: number;
}

export interface WatchHistoryLogItem {
  id: string;
  viewerLabel: string;
  durationMinutes: number;
  progressPercent: number;
  deviceType: string;
  watchedAt: string;
  isDemo: number;
  movieId: string;
  movieTitle: string;
  posterUrl: string;
}

export interface ReportItem {
  id: string;
  movieId: string;
  movieTitle: string;
  reporterLabel: string;
  reporterEmail?: string;
  issues?: string[];
  reason: string;
  details: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: string;
  resolvedAt?: string | null;
  isDemo: number;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  category: 'video' | 'report' | 'security' | 'content' | 'system';
  isRead: number;
  createdAt: string;
  isDemo: number;
}

export interface AdminAccountItem {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  status: 'active' | 'disabled';
  lastLoginAt?: string | null;
  createdAt: string;
}

export interface ActivityLogItem {
  id: string;
  actorName: string;
  actorRole: AdminRole;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface AnalyticsData {
  summary: {
    dailyViews: number;
    weeklyViews: number;
    monthlyViews: number;
    liveViews: number;
    liveWatchMinutes: number;
  };
  monthlySeries: Array<{
    label: string;
    views: number;
    watchMinutes: number;
    newUsers: number;
    isDemo: number;
  }>;
  mostWatched: Array<{
    id: string;
    title: string;
    posterUrl: string;
    viewsCount: number;
    watchTimeMinutes: number;
    releaseYear: number;
  }>;
  popularCategories: Array<{
    name: string;
    views: number;
  }>;
  userSummary: {
    totalUsers: number;
    activeUsers: number;
    blockedUsers: number;
  };
  deviceStats: Array<{
    device: string;
    sessions: number;
  }>;
}

export interface SiteSettings {
  site_name: string;
  site_tagline: string;
  site_logo: string;
  site_favicon: string;
  site_description: string;
  theme_accent: string;
  theme_secondary: string;
  homepage_hero_title: string;
  homepage_featured_enabled: string;
  social_youtube: string;
  social_github: string;
  social_instagram: string;
  social_facebook: string;
  social_telegram: string;
  social_email: string;
  social_linkedin: string;
  seo_keywords: string;
  seo_og_image: string;
  maintenance_mode: string;
  maintenance_message: string;
  ads_enabled?: string;
  ads_interval_seconds?: string;
  ads_initial_delay_seconds?: string;
  ads_max_per_session?: string;
  ads_placements?: string;
  welcome_notice_enabled?: string;
  welcome_notice_title?: string;
  welcome_notice_message?: string;
}

// ==========================================
// USER INFO & VISITOR INTELLIGENCE TYPES
// ==========================================

export interface VisitorSummaryItem {
  id: string;
  ipAddress: string;
  loggedInUserId: string;
  firstVisitAt: string;
  lastVisitAt: string;
  lastSeenAt?: string;
  totalVisits: number;
  totalPageViews: number;
  totalDownloads: number;
  totalShares: number;
  totalSearches?: number;
  totalWatches?: number;
  totalDurationSeconds: number;
  isReturning: boolean;
  isIpBlocked?: boolean;
  deviceBrand: string;
  deviceModel: string;
  deviceType: string;
  osName: string;
  osVersion: string;
  browserName: string;
  browserVersion: string;
  userAgent: string;
  screenResolution: string;
  viewport?: string;
  language?: string;
  timezone?: string;
  cpuCores?: number | null;
  deviceMemory?: number | null;
  touchPoints?: number | null;
  connectionType?: string;
  downlink?: number | null;
  rtt?: number | null;
  saveData?: boolean;
  country: string;
  countryCode: string;
  city: string;
  region: string;
  latitude: number | null;
  longitude: number | null;
  isp: string;
  connectionProvider: string;
  networkInfo: string;
  asn?: string;
  isVpn?: boolean;
  isProxy?: boolean;
  isTor?: boolean;
  isHosting?: boolean;
  riskScore?: number;
  riskFlags?: string[];
  isBot?: boolean;
  botName?: string;
  isLocal?: boolean;
  referrer?: string;
  landingPage?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmTerm?: string;
  utmContent?: string;
  lastPagePath: string;
  initialReferralCode: string;
}

export interface UserInfoOverview {
  kpis: {
    totalUniqueVisitors: number;
    todayVisitors: number;
    activeVisitorsNow: number;
    returningVisitors: number;
    newVisitors: number;
    totalVisits: number;
    totalPageViews: number;
    totalDownloads: number;
    totalShares: number;
    totalSearches?: number;
    totalWatches?: number;
    vpnProxyVisitors?: number;
    highRiskVisitors?: number;
    botsCount?: number;
    localCount?: number;
    referralVisits: number;
    referralNewVisitors: number;
    referralConversions: number;
    avgDurationSeconds: number;
    captureAttempts: number;
    blockedIpsCount: number;
  };
  charts: {
    dailySeries: Array<{ label: string; visits: number; uniqueVisitors: number }>;
    weeklySeries: Array<{ label: string; visits: number; uniqueVisitors: number }>;
    monthlySeries: Array<{ label: string; visits: number; uniqueVisitors: number }>;
    deviceBrands: Array<{ label: string; count: number }>;
    browsers: Array<{ label: string; count: number }>;
    countries: Array<{ label: string; count: number }>;
    deviceTypes: Array<{ label: string; count: number }>;
    isps?: Array<{ label: string; count: number }>;
    downloadStats: Array<{ label: string; count: number }>;
    referralStats: Array<{ code: string; platform: string; clicks: number; conversions: number }>;
  };
}

export interface VisitorsListResponse {
  items: VisitorSummaryItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filterOptions: { countries: string[] };
}

export interface VisitorProfileDetail {
  visitor: VisitorSummaryItem;
  sessions: Array<{
    id: string;
    startedAt: string;
    lastHeartbeatAt: string;
    endedAt: string | null;
    durationSeconds: number;
    pageViews: number;
    isActive: number;
    entryPage: string;
    referralCode: string;
    ipAddress: string;
  }>;
  pageViews: Array<{
    id: string;
    sessionId: string;
    pagePath: string;
    pageTitle: string;
    referrer: string;
    createdAt: string;
  }>;
  downloads: Array<{
    id: string;
    movieId: string;
    fileName: string;
    fileType: string;
    fileSizeBytes: number;
    bytesSent: number;
    status: 'initiated' | 'completed' | 'aborted' | 'redirected';
    sourcePage: string;
    createdAt: string;
  }>;
  shares: Array<{
    id: string;
    referralCode: string;
    platform: string;
    targetUrl: string;
    clicksCount: number;
    createdAt: string;
  }>;
  timeline: Array<{
    id: string;
    eventType: string;
    summary: string;
    pagePath: string;
    detectionMethod: string;
    createdAt: string;
  }>;
}

export interface BlockedIpItem {
  id: string;
  ipAddress: string;
  reason: string;
  blockedBy: string;
  createdAt: string;
}

export interface AdminHomepageSection {
  id: string;
  title: string;
  subtitle: string;
  ruleType: 'section' | 'category' | 'genre' | 'manual' | 'all-recent' | 'download-only';
  ruleValue: string;
  movieIds: string[];
  sortOrder: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type AdType = 'link' | 'image' | 'embed';

export type AdPlacementKey =
  | 'anywhere'
  | 'home'
  | 'movie_card'
  | 'watch_page'
  | 'download_button'
  | 'category_nav'
  | 'search'
  | 'actor_page'
  | 'banner_home'
  | 'banner_watch';

export interface AdItem {
  id: string;
  title: string;
  adType: AdType;
  targetUrl: string;
  imageUrl: string;
  htmlCode: string;
  durationSeconds: number;
  sortOrder: number;
  isActive: boolean;
  placements: AdPlacementKey[];
  createdAt?: string;
  updatedAt?: string;
}

export interface AdsGlobalConfig {
  enabled: boolean;
  intervalSeconds: number;
  initialDelaySeconds: number;
  maxPerSession: number;
  placements: AdPlacementKey[];
}

export interface AdLinkStatItem {
  adId: string;
  title: string;
  adType: string;
  targetUrl: string;
  isActive: boolean;
  clicks: number;
  uniqueVisitors: number;
  sharePercent: number;
  lastClickAt: string;
}

export interface AdLinkFlowItem {
  placement: string;
  adId: string;
  adTitle: string;
  targetUrl: string;
  clicks: number;
}

export interface AdsAnalyticsResponse {
  days: number;
  totalClicks: number;
  uniqueVisitors: number;
  activeLinksCount: number;
  topAd: AdLinkStatItem | null;
  byAd: AdLinkStatItem[];
  byPlacement: Array<{ placement: string; clicks: number }>;
  flows: AdLinkFlowItem[];
  dailySeries: Array<{ label: string; clicks: number }>;
}
