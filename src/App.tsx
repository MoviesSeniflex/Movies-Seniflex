import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Film, Search, Wrench } from 'lucide-react';
import { ActorSectionRow } from './components/ActorSectionRow';
import { AdOverlayManager } from './components/AdOverlayManager';
import { Footer, TutorialKey } from './components/Footer';
import { Header } from './components/Header';
import { InlineBannerAd } from './components/InlineBannerAd';
import { MovieCard } from './components/MovieCard';
import { MovieSectionRow } from './components/MovieSectionRow';
import { NoResultsView } from './components/NoResultsView';
import { WelcomeNoticeModal } from './components/WelcomeNoticeModal';
import { publicApi } from './services/adminApi';

const PrivacyModal = lazy(() =>
  import('./components/InfoModals').then((m) => ({ default: m.PrivacyModal }))
);
const SubscribeModal = lazy(() =>
  import('./components/InfoModals').then((m) => ({ default: m.SubscribeModal }))
);
const TutorialModal = lazy(() =>
  import('./components/InfoModals').then((m) => ({ default: m.TutorialModal }))
);
const AdminPortal = lazy(() =>
  import('./components/admin/AdminPortal').then((m) => ({ default: m.AdminPortal }))
);
const WatchPage = lazy(() =>
  import('./components/WatchPage').then((m) => ({ default: m.WatchPage }))
);
const ActorProfilePage = lazy(() =>
  import('./components/ActorProfilePage').then((m) => ({ default: m.ActorProfilePage }))
);
const WatchLaterPage = lazy(() =>
  import('./components/WatchLaterPage').then((m) => ({ default: m.WatchLaterPage }))
);
const ViewAllGrid = lazy(() =>
  import('./components/ViewAllGrid').then((m) => ({ default: m.ViewAllGrid }))
);
import { AdItem, SiteSettings } from './types/admin';
import { ActiveView, Actor, CATEGORY_LIST, HomepageSectionConfig, Movie } from './types/movie';
import { sanitizeSafeImageSrc } from './utils/adminLogic';
import { parseAdsGlobalConfig } from './utils/adsLogic';
import {
  filterMovies,
  getActorsByIndustry,
  getMoviesByActor,
  getMoviesForSection,
  getMoviesForSectionConfig,
  partitionHomepageSections,
  pruneWatchLaterIds,
  toggleWatchLaterId,
} from './utils/catalogLogic';
import { recordPageVisit, startVisitorTrackerLifecycle } from './utils/visitorTracker';
import { testConnection } from './lib/firebase';
import { subscribeToCloudCatalog } from './lib/catalogSync';
import {
  loadActors,
  loadMovies,
  loadWatchLaterIds,
  saveActors,
  saveMovies,
  saveWatchLaterIds,
} from './utils/storage';
import {
  buildHideUntilTimestamp,
  DEFAULT_WELCOME_NOTICE_MESSAGE,
  DEFAULT_WELCOME_NOTICE_TITLE,
  shouldShowWelcomeNotice,
  WELCOME_NOTICE_HIDE_KEY,
  WELCOME_NOTICE_SESSION_KEY,
} from './utils/welcomeNoticeLogic';

const DEFAULT_SETTINGS: SiteSettings = {
  site_name: 'Movies Seniflex',
  site_tagline: 'Made with love',
  site_logo: '/assets/logo-sm.jpg',
  site_favicon: '/assets/favicon-64.png',
  site_description:
    'Stream HD movies, regional dubbed releases, trending series, and actor collections.',
  theme_accent: '#14b8a6',
  theme_secondary: '#f5b915',
  homepage_hero_title: 'Recently Added & Updated',
  homepage_featured_enabled: 'true',
  social_youtube: 'https://www.youtube.com/@movieworldbd01',
  social_github: 'https://github.com',
  social_instagram: 'https://instagram.com',
  social_facebook: 'https://facebook.com',
  social_telegram: 'https://t.me',
  social_email: 'contact@moviesseniflex.com',
  social_linkedin: 'https://linkedin.com',
  seo_keywords: 'movies seniflex, hd movies, bollywood, hollywood, south dubbed',
  seo_og_image: '/assets/og-logo.jpg',
  maintenance_mode: 'false',
  maintenance_message:
    'We are performing scheduled maintenance. Please check back shortly.',
  welcome_notice_enabled: 'true',
  welcome_notice_title: DEFAULT_WELCOME_NOTICE_TITLE,
  welcome_notice_message: DEFAULT_WELCOME_NOTICE_MESSAGE,
};

function getInitialView(): ActiveView {
  if (typeof window !== 'undefined') {
    const path = window.location.pathname.toLowerCase();
    const params = new URLSearchParams(window.location.search);
    if (path === '/admin' || path.startsWith('/admin/') || params.get('admin') === '1') {
      return { type: 'admin' };
    }
  }
  return { type: 'home' };
}

export default function App() {
  const [movies, setMovies] = useState<Movie[]>(() => loadMovies());
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [actors, setActors] = useState<Actor[]>(() => loadActors());
  const [categories, setCategories] = useState<string[]>(() => Array.from(CATEGORY_LIST));
  const [homepageSections, setHomepageSections] = useState<HomepageSectionConfig[]>([]);
  const [ads, setAds] = useState<AdItem[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(DEFAULT_SETTINGS);
  const [watchLaterIds, setWatchLaterIds] = useState<string[]>(() => loadWatchLaterIds());
  const [ipBlocked, setIpBlocked] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [viewHistory, setViewHistory] = useState<ActiveView[]>(() => [getInitialView()]);

  const [showBackToTop, setShowBackToTop] = useState(false);
  const [adminSessionActive, setAdminSessionActive] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [subscribeOpen, setSubscribeOpen] = useState(false);
  const [tutorialKey, setTutorialKey] = useState<TutorialKey | null>(null);
  const [welcomeNoticeDismissed, setWelcomeNoticeDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const dismissedSession =
        window.sessionStorage.getItem(WELCOME_NOTICE_SESSION_KEY) === '1';
      const hideUntilRaw = window.localStorage.getItem(WELCOME_NOTICE_HIDE_KEY);
      return !shouldShowWelcomeNotice({
        enabledSetting: 'true',
        isAdminView: false,
        hideUntilRaw,
        dismissedThisSession: dismissedSession,
      });
    } catch {
      return false;
    }
  });

  const handleCloseWelcomeSession = useCallback(() => {
    try {
      window.sessionStorage.setItem(WELCOME_NOTICE_SESSION_KEY, '1');
    } catch {
      // ignore storage errors
    }
    setWelcomeNoticeDismissed(true);
  }, []);

  const handleHideWelcomeSevenDays = useCallback(() => {
    try {
      window.localStorage.setItem(
        WELCOME_NOTICE_HIDE_KEY,
        String(buildHideUntilTimestamp())
      );
      window.sessionStorage.setItem(WELCOME_NOTICE_SESSION_KEY, '1');
    } catch {
      // ignore storage errors
    }
    setWelcomeNoticeDismissed(true);
  }, []);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const catalogVersionRef = useRef<number>(0);
  const reloadInFlightRef = useRef<Promise<void> | null>(null);
  const pendingReloadRef = useRef(false);
  const cloudCatalogActiveRef = useRef(false);
  const currentView = viewHistory[viewHistory.length - 1] || { type: 'home' };

  const reloadCatalog = useCallback(async () => {
    if (reloadInFlightRef.current) {
      pendingReloadRef.current = true;
      return reloadInFlightRef.current;
    }
    const task = (async () => {
      try {
        const data = await publicApi.fetchCatalog();
        if (typeof data.version === 'number') {
          catalogVersionRef.current = data.version;
        }
        // Once Firestore cloud catalog is initialized, live onSnapshot is the master source of truth
        if (cloudCatalogActiveRef.current) {
          setCatalogLoaded(true);
          return;
        }
        if (Array.isArray(data.movies)) {
          const liveMovies = data.movies;
          setMovies(liveMovies);
          saveMovies(liveMovies);
          setWatchLaterIds((prev) => {
            const next = pruneWatchLaterIds(prev, liveMovies);
            return next.length === prev.length ? prev : next;
          });
        }
        if (Array.isArray(data.actors)) {
          setActors(data.actors);
          saveActors(data.actors);
        }
        if (Array.isArray(data.categories) || Array.isArray(data.genres)) {
          const activeCategoryNames = new Set(
            (Array.isArray(data.categories) ? data.categories : []).map((c) => c.name)
          );
          const activeGenreNames = new Set(
            (Array.isArray(data.genres) ? data.genres : []).map((g) => g.name)
          );
          const orderedBase = CATEGORY_LIST.filter(
            (name) => activeCategoryNames.has(name) || activeGenreNames.has(name)
          );
          const baseSet = new Set<string>(CATEGORY_LIST);
          const customCategoryExtras = (Array.isArray(data.categories) ? data.categories : [])
            .map((c) => c.name)
            .filter((name) => !baseSet.has(name));
          const customGenreExtras = (Array.isArray(data.genres) ? data.genres : [])
            .map((g) => g.name)
            .filter((name) => !baseSet.has(name) && name !== 'Drama' && !customCategoryExtras.includes(name));
          const combined = [...orderedBase, ...customCategoryExtras, ...customGenreExtras];
          setCategories(combined);
        }
        if (Array.isArray(data.homepageSections)) {
          setHomepageSections(data.homepageSections);
        }
        if (Array.isArray(data.ads)) {
          setAds(data.ads);
        }
        if (data.settings) {
          setSiteSettings((prev) => ({ ...prev, ...data.settings }));
        }
        setCatalogLoaded(true);
      } catch (err) {
        if (err && typeof err === 'object' && 'status' in err && (err as { status?: number }).status === 403) {
          setIpBlocked(true);
        }
        // Keep current catalog cleanly if API is temporarily unreachable
      } finally {
        reloadInFlightRef.current = null;
        if (pendingReloadRef.current) {
          pendingReloadRef.current = false;
          void reloadCatalog();
        }
      }
    })();
    reloadInFlightRef.current = task;
    return task;
  }, []);

  const broadcastCatalogSync = useCallback(() => {
    const stamp = String(Date.now());
    try {
      localStorage.setItem('seniflex_catalog_sync_at', stamp);
    } catch {
      // Ignore storage errors
    }
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        const ch = new BroadcastChannel('seniflex-catalog-sync');
        ch.postMessage({ type: 'catalog-updated', at: stamp });
        ch.close();
      } catch {
        // Ignore BroadcastChannel errors
      }
    }
  }, []);

  const handleCatalogMutated = useCallback(() => {
    reloadCatalog();
    broadcastCatalogSync();
  }, [reloadCatalog, broadcastCatalogSync]);

  useEffect(() => {
    reloadCatalog();
    testConnection().catch(() => {});

    const unsubscribeCloud = subscribeToCloudCatalog({
      onCloudActiveChange: (active) => {
        cloudCatalogActiveRef.current = active;
        if (active) {
          setCatalogLoaded(true);
        } else {
          void reloadCatalog();
        }
      },
      onMovies: (liveMovies) => {
        setMovies(liveMovies);
        saveMovies(liveMovies);
        setWatchLaterIds((prev) => {
          const next = pruneWatchLaterIds(prev, liveMovies);
          return next.length === prev.length ? prev : next;
        });
        setCatalogLoaded(true);
      },
      onHomepageSections: (sections) => {
        setHomepageSections(sections);
      },
      onActors: (liveActors) => {
        setActors(liveActors);
        saveActors(liveActors);
      },
      onCategories: (combinedCategories) => {
        if (combinedCategories.length > 0) {
          setCategories(combinedCategories);
        }
      },
      onAds: (liveAds) => {
        setAds(liveAds);
      },
      onSettings: (nextSettings) => {
        setSiteSettings((prev) => ({ ...prev, ...nextSettings }));
      },
    });

    return () => {
      unsubscribeCloud();
    };
  }, [reloadCatalog]);

  useEffect(() => {
    if (currentView.type === 'admin') return;
    const stop = startVisitorTrackerLifecycle(() => setIpBlocked(true));
    return stop;
  }, [currentView.type]);

  const lastTrackedPathRef = useRef<string>('');
  useEffect(() => {
    if (currentView.type === 'admin') return;
    const pathKey =
      currentView.type === 'watch'
        ? `/watch/${currentView.movieId}`
        : currentView.type === 'section'
        ? `/section/${currentView.sectionId}`
        : currentView.type === 'actor-profile'
        ? `/actor/${encodeURIComponent(currentView.actorName)}`
        : currentView.type === 'watch-later'
        ? '/watch-later'
        : '/';
    if (!lastTrackedPathRef.current) {
      lastTrackedPathRef.current = pathKey;
      return;
    }
    if (lastTrackedPathRef.current !== pathKey) {
      lastTrackedPathRef.current = pathKey;
      recordPageVisit(pathKey, document.title, false).catch(() => {});
    }
  }, [currentView]);

  useEffect(() => {
    let eventSource: EventSource | null = null;
    let versionTimer: number | null = null;

    const checkCatalogVersion = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await publicApi.fetchCatalogVersion();
        if (typeof res.version === 'number' && res.version !== catalogVersionRef.current) {
          reloadCatalog();
        }
      } catch {
        // Ignore transient network hiccups
      }
    };

    const startVersionPolling = () => {
      if (versionTimer !== null) return;
      versionTimer = window.setInterval(checkCatalogVersion, 3000);
    };

    const stopVersionPolling = () => {
      if (versionTimer !== null) {
        window.clearInterval(versionTimer);
        versionTimer = null;
      }
    };

    // Always run lightweight polling alongside SSE because reverse proxies/iframes may buffer SSE events
    startVersionPolling();

    if (currentView.type === 'home' && catalogVersionRef.current > 0) {
      void checkCatalogVersion();
    }

    if (typeof window !== 'undefined' && 'EventSource' in window) {
      eventSource = new EventSource('/api/catalog/events');
      eventSource.addEventListener('catalog-updated', () => {
        reloadCatalog();
      });
      eventSource.onerror = () => {
        startVersionPolling();
      };
    }

    let channel: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        channel = new BroadcastChannel('seniflex-catalog-sync');
        channel.onmessage = () => {
          reloadCatalog();
        };
      } catch {
        // Ignore BroadcastChannel errors
      }
    }

    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'seniflex_catalog_sync_at') {
        reloadCatalog();
      }
    };

    const handleWindowFocus = () => {
      if (currentView.type !== 'admin') {
        checkCatalogVersion();
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && currentView.type !== 'admin') {
        checkCatalogVersion();
      }
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      stopVersionPolling();
      eventSource?.close();
      channel?.close();
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [currentView.type, reloadCatalog]);

  useEffect(() => {
    const titleName = siteSettings.site_name || 'Movies Seniflex';
    const titleTagline = siteSettings.site_tagline || 'Made with love';
    const fullTitle =
      currentView.type === 'admin'
        ? `${titleName} — Admin Panel`
        : `${titleName} — ${titleTagline}`;
    document.title = fullTitle;

    const descMeta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (descMeta && siteSettings.site_description) {
      descMeta.content = siteSettings.site_description;
    }
    const ogTitleMeta = document.querySelector<HTMLMetaElement>('meta[property="og:title"]');
    if (ogTitleMeta) {
      ogTitleMeta.content = fullTitle;
    }
    const ogDescMeta = document.querySelector<HTMLMetaElement>('meta[property="og:description"]');
    if (ogDescMeta && siteSettings.site_description) {
      ogDescMeta.content = siteSettings.site_description;
    }
    const keywordsMeta = document.querySelector<HTMLMetaElement>('meta[name="keywords"]');
    if (keywordsMeta && siteSettings.seo_keywords) {
      keywordsMeta.content = siteSettings.seo_keywords;
    }

    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (iconLink && siteSettings.site_favicon) {
      iconLink.href = sanitizeSafeImageSrc(
        siteSettings.site_favicon,
        '/assets/favicon-64.png'
      );
    }
  }, [
    siteSettings.site_name,
    siteSettings.site_tagline,
    siteSettings.site_description,
    siteSettings.seo_keywords,
    siteSettings.site_favicon,
    currentView.type,
  ]);

  useEffect(() => {
    saveWatchLaterIds(watchLaterIds);
  }, [watchLaterIds]);

  useEffect(() => {
    const handleScroll = () => {
      setShowBackToTop(window.scrollY > 300);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const navigateTo = (nextView: ActiveView) => {
    setViewHistory((prev) => [...prev, nextView]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goBack = () => {
    setViewHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : [{ type: 'home' }]));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resetHome = () => {
    setSearchQuery('');
    setActiveCategory(null);
    setViewHistory([{ type: 'home' }]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCategoryToggle = (category: string) => {
    setActiveCategory((prev) => (prev === category ? null : category));
    if (currentView.type !== 'home') {
      setViewHistory([{ type: 'home' }]);
    }
  };

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    if (value.trim() && currentView.type !== 'home') {
      setViewHistory([{ type: 'home' }]);
    }
  };

  const handleFloatingSearchClick = () => {
    if (currentView.type !== 'home') {
      setViewHistory([{ type: 'home' }]);
    }
    setMobileSearchOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 180);
  };

  const handleToggleWatchLater = (movieId: string) => {
    setWatchLaterIds((prev) => toggleWatchLaterId(prev, movieId));
  };

  const isFiltering = Boolean(searchQuery.trim() || activeCategory);
  const filteredMovies = useMemo(
    () => filterMovies(movies, searchQuery, activeCategory),
    [movies, searchQuery, activeCategory]
  );

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2 || currentView.type === 'admin') return;
    const timer = window.setTimeout(() => {
      import('./utils/visitorTracker')
        .then(({ trackSearchEvent }) => trackSearchEvent(q))
        .catch(() => {});
    }, 900);
    return () => window.clearTimeout(timer);
  }, [searchQuery, currentView.type]);

  const bollywoodActors = useMemo(
    () => getActorsByIndustry(actors, 'bollywood'),
    [actors]
  );
  const southActors = useMemo(
    () => getActorsByIndustry(actors, 'south'),
    [actors]
  );

  const savedMoviesList = useMemo(
    () => movies.filter((m) => watchLaterIds.includes(m.id)),
    [movies, watchLaterIds]
  );

  const adsConfig = useMemo(() => parseAdsGlobalConfig(siteSettings), [siteSettings]);

  const sectionMeta: HomepageSectionConfig[] = useMemo(() => {
    if (catalogLoaded) {
      return [...homepageSections]
        .filter((s) => s.isActive !== false)
        .sort((a, b) => a.sortOrder - b.sortOrder);
    }
    if (homepageSections.length > 0) {
      return [...homepageSections]
        .filter((s) => s.isActive !== false)
        .sort((a, b) => a.sortOrder - b.sortOrder);
    }
    return [
      {
        id: 'recently-added',
        title: siteSettings.homepage_hero_title || 'Recently Added & Updated',
        ruleType: 'section',
        ruleValue: 'recently-added',
        sortOrder: 1,
        isActive: true,
      },
      {
        id: 'hollywood',
        title: 'Hollywood Latest Releases',
        subtitle: 'Includes international content',
        ruleType: 'section',
        ruleValue: 'hollywood',
        sortOrder: 2,
        isActive: true,
      },
      {
        id: 'bollywood',
        title: 'Bollywood Latest Releases',
        ruleType: 'section',
        ruleValue: 'bollywood',
        sortOrder: 3,
        isActive: true,
      },
      {
        id: 'south-regional',
        title: 'South & Regional Dubbed',
        ruleType: 'section',
        ruleValue: 'south-regional',
        sortOrder: 4,
        isActive: true,
      },
      {
        id: 'trending',
        title: 'Top Trending Content',
        ruleType: 'section',
        ruleValue: 'trending',
        sortOrder: 5,
        isActive: true,
      },
    ];
  }, [catalogLoaded, homepageSections, siteSettings.homepage_hero_title]);

  // Full-Screen Professional Admin Portal (owner-only authentication enforced)
  if (currentView.type === 'admin') {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#0e131f] flex items-center justify-center">
            <div className="w-8 h-8 rounded-full border-2 border-[#14b8a6] border-t-transparent animate-spin" />
          </div>
        }
      >
        <AdminPortal
          siteSettings={siteSettings}
          onBackToStorefront={() => {
            reloadCatalog();
            resetHome();
          }}
          onCatalogMutated={handleCatalogMutated}
          onSettingsUpdated={(next) => {
            setSiteSettings((prev) => ({ ...prev, ...next }));
            handleCatalogMutated();
          }}
          onAuthStateChange={setAdminSessionActive}
        />
      </Suspense>
    );
  }

  // Blocked IP Gate for Public Storefront
  if (ipBlocked) {
    return (
      <div className="min-h-screen bg-[#0e131f] text-[#f8fafc] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="max-w-md rounded-2xl bg-[#161d2f] border border-rose-500/30 p-8 space-y-3 shadow-2xl">
          <h1 className="font-display text-2xl font-bold text-[#f8fafc]">Access Blocked</h1>
          <p className="text-sm text-[#94a3b8] leading-relaxed">
            Access from your network IP address has been restricted by the site administrator.
          </p>
        </div>
      </div>
    );
  }

  // Maintenance Mode Gate for Public Storefront
  if (siteSettings.maintenance_mode === 'true') {
    return (
      <div className="min-h-screen bg-[#0e131f] text-[#f8fafc] flex flex-col items-center justify-center p-6 text-center space-y-6">
        <div className="w-16 h-16 rounded-full bg-[#131a29] border border-white/10 flex items-center justify-center text-[#f5b915]">
          <Wrench className="w-7 h-7" aria-hidden="true" />
        </div>
        <div className="max-w-md space-y-2">
          <h1 className="font-display text-2xl font-bold text-[#f8fafc]">
            {siteSettings.site_name} Maintenance
          </h1>
          <p className="text-sm text-[#94a3b8] leading-relaxed">
            {siteSettings.maintenance_message}
          </p>
        </div>
      </div>
    );
  }

  const renderMainContent = () => {
    if (currentView.type === 'watch') {
      const targetMovie = movies.find((m) => m.id === currentView.movieId);
      if (!targetMovie) {
        return (
          <div className="max-w-[1440px] mx-auto px-6 py-16 text-center space-y-4">
            <p className="text-lg font-bold text-[#f8fafc]">Movie not found.</p>
            <button
              type="button"
              onClick={resetHome}
              className="px-5 py-2 rounded-full bg-[#f5b915] text-[#0e131f] text-sm font-bold cursor-pointer"
            >
              Return Home
            </button>
          </div>
        );
      }

      return (
        <WatchPage
          movie={targetMovie}
          allMovies={movies}
          watchLaterIds={watchLaterIds}
          onBack={goBack}
          onGoHome={resetHome}
          onOpenSearch={handleFloatingSearchClick}
          onSelectCategory={(category) => {
            setActiveCategory(category);
            setSearchQuery('');
            setViewHistory([{ type: 'home' }]);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onSelectMovie={(mov) =>
            navigateTo({ type: 'watch', movieId: mov.id, fromSection: 'Recommended' })
          }
          onToggleWatchLater={handleToggleWatchLater}
          onSelectActorName={(actorName) =>
            navigateTo({ type: 'actor-profile', actorName })
          }
          bannerSlot={
            <InlineBannerAd ads={ads} config={adsConfig} slot="banner_watch" />
          }
        />
      );
    }

    if (currentView.type === 'watch-later') {
      return (
        <WatchLaterPage
          savedMovies={savedMoviesList}
          watchLaterIds={watchLaterIds}
          onBack={resetHome}
          onSelectMovie={(mov) =>
            navigateTo({ type: 'watch', movieId: mov.id, fromSection: 'Watch later' })
          }
          onToggleWatchLater={handleToggleWatchLater}
          onClearAll={() => setWatchLaterIds([])}
        />
      );
    }

    if (currentView.type === 'section') {
      const matchedConfig = sectionMeta.find((s) => s.id === currentView.sectionId);
      const sectionMovies = matchedConfig
        ? getMoviesForSectionConfig(movies, matchedConfig)
        : getMoviesForSection(movies, currentView.sectionId);
      return (
        <ViewAllGrid
          mode="movies"
          title={currentView.title}
          subtitle={currentView.subtitle}
          movies={sectionMovies}
          watchLaterIds={watchLaterIds}
          onBack={goBack}
          onGoHome={resetHome}
          onSelectMovie={(mov) =>
            navigateTo({
              type: 'watch',
              movieId: mov.id,
              fromSection: currentView.title,
            })
          }
          onToggleWatchLater={handleToggleWatchLater}
        />
      );
    }

    if (currentView.type === 'actors-all') {
      const list =
        currentView.industry === 'bollywood' ? bollywoodActors : southActors;
      return (
        <ViewAllGrid
          mode="actors"
          industry={currentView.industry}
          actors={list}
          onBack={goBack}
          onSelectActor={(actor) =>
            navigateTo({ type: 'actor-profile', actorName: actor.name })
          }
        />
      );
    }

    if (currentView.type === 'actor-profile') {
      const actorRecord = actors.find(
        (a) => a.name.toLowerCase() === currentView.actorName.toLowerCase()
      );
      const actorMovies = getMoviesByActor(movies, currentView.actorName);
      return (
        <ActorProfilePage
          actorName={currentView.actorName}
          actorRecord={actorRecord}
          movies={actorMovies}
          watchLaterIds={watchLaterIds}
          onBack={goBack}
          onGoHome={resetHome}
          onSelectMovie={(mov) =>
            navigateTo({
              type: 'watch',
              movieId: mov.id,
              fromSection: currentView.actorName,
            })
          }
          onToggleWatchLater={handleToggleWatchLater}
        />
      );
    }

    if (isFiltering) {
      if (filteredMovies.length === 0) {
        return (
          <NoResultsView
            query={searchQuery.trim() || activeCategory || ''}
            onExploreMore={resetHome}
          />
        );
      }

      return (
        <div className="max-w-full mx-auto px-3 sm:px-4 py-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="border-l-[3px] border-[#14b8a6] pl-2.5">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-[#f8fafc]">
                {activeCategory ? `${activeCategory}` : 'Search Results'}
                {searchQuery.trim() ? ` · "${searchQuery.trim()}"` : ''}
              </h1>
              <p className="text-xs text-[#94a3b8] mt-0.5 tabular-nums">
                Showing {filteredMovies.length}{' '}
                {filteredMovies.length === 1 ? 'result' : 'results'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8 gap-2">
            {filteredMovies.map((movie) => (
              <MovieCard
                key={movie.id}
                movie={movie}
                isSaved={watchLaterIds.includes(movie.id)}
                onSelect={(mov) =>
                  navigateTo({
                    type: 'watch',
                    movieId: mov.id,
                    fromSection: activeCategory || 'Search',
                  })
                }
                onToggleWatchLater={handleToggleWatchLater}
                compact
              />
            ))}
          </div>
        </div>
      );
    }

    return (
      <div className="max-w-full mx-auto px-2.5 sm:px-4 py-2 sm:py-3 space-y-2.5 sm:space-y-3.5">
        {(() => {
          const visibleSections = sectionMeta.filter(
            (sec) =>
              sec.id !== 'trending' || siteSettings.homepage_featured_enabled !== 'false'
          );
          const { beforeActors, afterActors } = partitionHomepageSections(visibleSections);

          const renderHomepageRow = (sec: HomepageSectionConfig, idx: number, showInlineAd = false) => (
            <div key={sec.id} className="space-y-2.5 sm:space-y-3.5">
              <MovieSectionRow
                title={sec.title}
                subtitle={sec.subtitle}
                movies={getMoviesForSectionConfig(movies, sec)}
                watchLaterIds={watchLaterIds}
                priority={idx === 0}
                deferRender={idx >= 2}
                onSelectMovie={(mov) =>
                  navigateTo({
                    type: 'watch',
                    movieId: mov.id,
                    fromSection: sec.title,
                  })
                }
                onToggleWatchLater={handleToggleWatchLater}
                onViewAll={() =>
                  navigateTo({
                    type: 'section',
                    sectionId: sec.id,
                    title: sec.title,
                    subtitle: sec.subtitle,
                  })
                }
              />
              {showInlineAd && (
                <InlineBannerAd ads={ads} config={adsConfig} slot="banner_home" />
              )}
            </div>
          );

          return (
            <>
              {beforeActors.map((sec, idx) => renderHomepageRow(sec, idx, idx === 2))}

              {catalogLoaded && movies.length === 0 && (
                <div className="max-w-lg mx-auto my-8 rounded-2xl bg-[#1b2436] border border-white/10 p-8 text-center space-y-2.5">
                  <div className="w-11 h-11 rounded-full bg-[#131a29] border border-white/10 flex items-center justify-center mx-auto">
                    <Film className="w-5 h-5 text-[#14b8a6]" aria-hidden="true" />
                  </div>
                  <h2 className="font-display text-lg font-bold text-[#f8fafc]">
                    No movies added yet
                  </h2>
                  <p className="text-sm text-[#94a3b8] leading-relaxed">
                    Only movies added from the Admin Panel will appear here.
                  </p>
                </div>
              )}

              {/* Actor Showcase Sections */}
              <ActorSectionRow
                title="Movies by bollywood actors"
                actors={bollywoodActors}
                onSelectActor={(actor) =>
                  navigateTo({ type: 'actor-profile', actorName: actor.name })
                }
                onViewAll={() =>
                  navigateTo({ type: 'actors-all', industry: 'bollywood' })
                }
              />

              <ActorSectionRow
                title="Movies by south actors"
                actors={southActors}
                onSelectActor={(actor) =>
                  navigateTo({ type: 'actor-profile', actorName: actor.name })
                }
                onViewAll={() =>
                  navigateTo({ type: 'actors-all', industry: 'south' })
                }
              />

              {afterActors.map((sec, idx) =>
                renderHomepageRow(sec, beforeActors.length + idx, false)
              )}
            </>
          );
        })()}
      </div>
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#141923] text-[#f8fafc]">
      {currentView.type !== 'watch' && (
        <Header
          searchQuery={searchQuery}
          onSearchChange={handleSearchChange}
          activeCategory={activeCategory}
          onCategoryToggle={handleCategoryToggle}
          onResetHome={resetHome}
          onOpenWatchLater={() => navigateTo({ type: 'watch-later' })}
          onOpenAdmin={() => navigateTo({ type: 'admin' })}
          showAdminButton={adminSessionActive}
          watchLaterCount={savedMoviesList.length}
          searchInputRef={searchInputRef}
          siteName={siteSettings.site_name}
          siteTagline={siteSettings.site_tagline}
          siteLogo={siteSettings.site_logo}
          categories={catalogLoaded ? categories : undefined}
          mobileSearchOpen={mobileSearchOpen}
          onMobileSearchOpenChange={setMobileSearchOpen}
        />
      )}

      {showBackToTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className={`fixed ${
            currentView.type === 'watch'
              ? 'top-16'
              : 'top-[46px] md:top-[104px]'
          } left-1/2 -translate-x-1/2 z-40 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-black/80 hover:bg-black/95 backdrop-blur-md border border-white/15 text-[11px] sm:text-xs font-semibold text-[#f8fafc] shadow-lg transition-all cursor-pointer`}
          aria-label="Back to top"
        >
          <ArrowUp className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#f5b915]" aria-hidden="true" />
          <span>Back to top</span>
        </button>
      )}

      <main className="flex-1">
        <Suspense
          fallback={
            <div className="min-h-[60vh] flex items-center justify-center">
              <div className="w-7 h-7 rounded-full border-2 border-[#14b8a6] border-t-transparent animate-spin" />
            </div>
          }
        >
          {renderMainContent()}
        </Suspense>
      </main>

      <Footer
        onOpenPrivacy={() => setPrivacyOpen(true)}
        onOpenTutorial={(key) => setTutorialKey(key)}
        onOpenSubscribeModal={() => setSubscribeOpen(true)}
        onSecretAdminTrigger={() => navigateTo({ type: 'admin' })}
        siteSettings={siteSettings}
      />

      <button
        type="button"
        onClick={handleFloatingSearchClick}
        aria-label="Open and focus search"
        className="fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-40 w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-[#14b8a6] hover:brightness-110 text-[#0e131f] shadow-xl shadow-black/40 flex items-center justify-center transition-transform duration-150 hover:scale-105 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f5b915]"
      >
        <Search className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.5]" aria-hidden="true" />
      </button>

      <Suspense fallback={null}>
        {privacyOpen && (
          <PrivacyModal
            isOpen={privacyOpen}
            onClose={() => setPrivacyOpen(false)}
          />
        )}

        {tutorialKey && (
          <TutorialModal
            tutorialKey={tutorialKey}
            onClose={() => setTutorialKey(null)}
          />
        )}

        {subscribeOpen && (
          <SubscribeModal
            isOpen={subscribeOpen}
            onClose={() => setSubscribeOpen(false)}
          />
        )}
      </Suspense>

      <AdOverlayManager
        ads={ads}
        config={adsConfig}
        currentViewType={currentView.type}
      />

      <WelcomeNoticeModal
        isOpen={shouldShowWelcomeNotice({
          enabledSetting: siteSettings.welcome_notice_enabled,
          isAdminView: false,
          dismissedThisSession: welcomeNoticeDismissed,
        })}
        title={siteSettings.welcome_notice_title}
        message={siteSettings.welcome_notice_message}
        telegramUrl={siteSettings.social_telegram}
        instagramUrl={siteSettings.social_instagram}
        youtubeUrl={siteSettings.social_youtube}
        onCloseSession={handleCloseWelcomeSession}
        onHideForSevenDays={handleHideWelcomeSevenDays}
      />
    </div>
  );
}
