import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  ChevronRight,
  Cloud,
  CloudOff,
  Film,
  Flag,
  FolderTree,
  History,
  LayoutDashboard,
  LayoutList,
  LogOut,
  Megaphone,
  Radar,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  PlusSquare,
  Settings,
  Shield,
  Tags,
  Users,
  Video,
  X,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  OWNER_FIREBASE_EMAIL,
  signInOwnerWithGoogle,
  signOutFirebase,
} from '../../lib/firebase';
import {
  fetchFullCatalogFromCloud,
  isCloudCatalogInitialized,
  purgeLegacyDemoCatalogFromCloud,
  pushFullCatalogToCloud,
  syncMoviesBatchToCloud,
} from '../../lib/catalogSync';
import {
  clearPendingCloudMovieIds,
  getPendingCloudMovieIds,
} from '../../utils/movieCloudPayload';
import { adminApi, publicApi, setAdminToken, setOnUnauthorizedHandler } from '../../services/adminApi';
import {
  AdminMovieItem,
  AdminSectionKey,
  AdminSessionUser,
  SiteSettings,
} from '../../types/admin';
import { computeRolePermissions, sanitizeSafeImageSrc } from '../../utils/adminLogic';
import { AdminAnalyticsView } from './AdminAnalyticsView';
import { AdminAuthScreen } from './AdminAuthScreen';
import { AdminDashboardOverview } from './AdminDashboardOverview';
import { AdminEngagementViews } from './AdminEngagementViews';
import { AdminMovieForm } from './AdminMovieForm';
import { AdminMoviesTable } from './AdminMoviesTable';
import { AdminSecurityView } from './AdminSecurityView';
import { AdminSettingsView } from './AdminSettingsView';
import { AdminTaxonomyManager } from './AdminTaxonomyManager';
import { AdminUserInfoView } from './AdminUserInfoView';
import { AdminAdsManager } from './AdminAdsManager';
import { AdminHomepageSectionsManager } from './AdminHomepageSectionsManager';
import { AdminHomeShowFirstView } from './AdminHomeShowFirstView';
import { AdminUsersManager } from './AdminUsersManager';
import { AdminVideoManager } from './AdminVideoManager';

interface AdminPortalProps {
  siteSettings: SiteSettings;
  onBackToStorefront: () => void;
  onCatalogMutated: () => void;
  onSettingsUpdated: (nextSettings: SiteSettings) => void;
  onAuthStateChange?: (authenticated: boolean) => void;
}

const SIDEBAR_ITEMS: Array<{
  key: AdminSectionKey;
  label: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  { key: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { key: 'movies', label: 'All Movies', Icon: Film },
  { key: 'add-movie', label: 'Add New Movie', Icon: PlusSquare },
  { key: 'user-info', label: 'USER INFO', Icon: Radar },
  { key: 'homepage-sections', label: 'Homepage Sections', Icon: LayoutList },
  { key: 'home-show-first', label: 'HOME SHOW FIRST', Icon: Pin },
  { key: 'ads', label: 'ADS', Icon: Megaphone },
  { key: 'categories', label: 'Categories', Icon: FolderTree },
  { key: 'genres', label: 'Genres', Icon: Tags },
  { key: 'videos', label: 'Video Management', Icon: Video },
  { key: 'users', label: 'Users Management', Icon: Users },
  { key: 'comments', label: 'Comments & Reviews', Icon: MessageSquare },
  { key: 'watch-history', label: 'Watch History', Icon: History },
  { key: 'analytics', label: 'Analytics', Icon: BarChart3 },
  { key: 'reports', label: 'User Reports', Icon: Flag },
  { key: 'notifications', label: 'Notifications', Icon: Bell },
  { key: 'admins', label: 'Admin Management', Icon: Shield },
  { key: 'settings', label: 'Settings', Icon: Settings },
];

export const AdminPortal: React.FC<AdminPortalProps> = ({
  siteSettings,
  onBackToStorefront,
  onCatalogMutated,
  onSettingsUpdated,
  onAuthStateChange,
}) => {
  const [authChecked, setAuthChecked] = useState(false);
  const [adminUser, setAdminUser] = useState<AdminSessionUser | null>(null);

  const [activeSection, setActiveSection] = useState<AdminSectionKey>('dashboard');
  const [editingMovie, setEditingMovie] = useState<AdminMovieItem | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [openReportsCount, setOpenReportsCount] = useState(0);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [cloudConnected, setCloudConnected] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudHydrating, setCloudHydrating] = useState(false);
  const [syncEpoch, setSyncEpoch] = useState(0);
  const [cloudMessage, setCloudMessage] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const autoCloudInitRef = React.useRef(false);
  const autoGoogleLoginRef = React.useRef(false);

  const [pendingNotice, setPendingNotice] = useState<{
    tone: 'success' | 'warning';
    text: string;
  } | null>(null);

  const flushPendingLocalMoviesToCloud = async (): Promise<number> => {
    const pendingIds = getPendingCloudMovieIds();
    if (pendingIds.length === 0) return 0;
    const localRes = await adminApi.getMovies({ pageSize: 500 });
    const localItems = localRes.items || [];
    const byId = new Map(localItems.map((m) => [m.id, m]));
    const toPush = pendingIds
      .map((id) => byId.get(id))
      .filter((item): item is AdminMovieItem => Boolean(item));
    const missingIds = pendingIds.filter((id) => !byId.has(id));
    if (missingIds.length > 0) {
      clearPendingCloudMovieIds(missingIds);
    }
    if (toPush.length === 0) return 0;
    const pushedCount = await syncMoviesBatchToCloud(toPush);
    if (pushedCount > 0) {
      clearPendingCloudMovieIds(toPush.map((m) => m.id));
    }
    return pushedCount;
  };

  const pushCatalogSnapshotToCloud = async () => {
    const [movRes, secRes, catRes, genRes, setRes, pubRes, adsRes] = await Promise.all([
      adminApi.getMovies({ pageSize: 500 }),
      adminApi.getSections(),
      adminApi.getCategories(),
      adminApi.getGenres(),
      adminApi.getSettings(),
      publicApi.fetchCatalog(),
      adminApi.getAds(),
    ]);
    return pushFullCatalogToCloud({
      movies: movRes.items || [],
      sections: secRes.sections || [],
      actors: pubRes.actors || [],
      categories: catRes.categories || [],
      genres: genRes.genres || [],
      settings: setRes.settings,
      ads: adsRes.ads || [],
    });
  };

  const syncLocalDbFromCloud = async () => {
    // Push any local-only unsynced movies first so they are never lost or hidden by Cloud restore
    const pushedPending = await flushPendingLocalMoviesToCloud().catch((err) => {
      console.warn('Pending movie upload failed:', err);
      return 0;
    });
    const purged = await purgeLegacyDemoCatalogFromCloud();
    const snapshot = await fetchFullCatalogFromCloud();
    const hasCloudData =
      snapshot.movies.length > 0 ||
      snapshot.sections.length > 0 ||
      snapshot.actors.length > 0 ||
      snapshot.categories.length > 0 ||
      snapshot.genres.length > 0 ||
      snapshot.ads.length > 0 ||
      Object.keys(snapshot.settings).length > 0;

    if (hasCloudData) {
      const result = await adminApi.restoreFromCloud(snapshot);
      if (Object.keys(snapshot.settings).length > 0) {
        try {
          const freshSettings = await adminApi.getSettings();
          onSettingsUpdated(freshSettings.settings);
        } catch {
          // Keep current settings if read fails
        }
      }
      setSyncEpoch((prev) => prev + 1);
      await refreshDashboardBadges();
      onCatalogMutated();
      return {
        restored: true,
        counts: result.restored,
        purged,
        pushedPending,
      };
    }

    return {
      restored: false,
      counts: { movies: 0, sections: 0, actors: 0, categories: 0, genres: 0, settings: 0 },
      purged,
      pushedPending,
    };
  };

  const handleConnectCloudSync = async () => {
    setCloudBusy(true);
    setCloudError(null);
    setCloudMessage(null);
    try {
      const user =
        auth.currentUser &&
        auth.currentUser.emailVerified &&
        auth.currentUser.email?.toLowerCase() === OWNER_FIREBASE_EMAIL
          ? auth.currentUser
          : await signInOwnerWithGoogle();
      if (!user) throw new Error('Google sign-in did not complete.');
      setCloudConnected(true);
      autoCloudInitRef.current = true;

      const initialized = await isCloudCatalogInitialized();
      const cloudResult = await syncLocalDbFromCloud();
      if (cloudResult.restored) {
        const pushedNote =
          cloudResult.pushedPending > 0
            ? ` Uploaded ${cloudResult.pushedPending} pending movie(s) first.`
            : '';
        setPendingNotice(null);
        setCloudMessage(
          `Synced with permanent Cloud: ${cloudResult.counts.movies} movies, ${cloudResult.counts.sections} sections, and ${cloudResult.counts.actors} actors loaded.${pushedNote}`
        );
      } else if (!initialized) {
        const res = await pushCatalogSnapshotToCloud();
        setPendingNotice(null);
        setCloudMessage(
          `Cloud Sync initialized: ${res.movies} movies and ${res.sections} sections backed up to Cloud.`
        );
        setSyncEpoch((prev) => prev + 1);
        onCatalogMutated();
      } else {
        setPendingNotice(null);
        setCloudMessage('Cloud Sync connected. Your permanent catalog is up to date.');
      }
      setTimeout(() => setCloudMessage(null), 5000);
    } catch (err) {
      setCloudError(
        err instanceof Error ? err.message : 'Unable to connect Google Cloud Sync.'
      );
    } finally {
      setCloudBusy(false);
    }
  };

  const refreshAuthStatus = async () => {
    try {
      const res = await adminApi.getAuthStatus();
      if (res.authenticated && res.admin) {
        setAdminUser(res.admin);
      } else if (
        auth.currentUser &&
        auth.currentUser.emailVerified &&
        auth.currentUser.email?.toLowerCase() === OWNER_FIREBASE_EMAIL &&
        !autoGoogleLoginRef.current
      ) {
        autoGoogleLoginRef.current = true;
        try {
          const idToken = await auth.currentUser.getIdToken();
          const gRes = await adminApi.loginWithGoogle(idToken);
          if (gRes.token && gRes.admin) {
            setAdminToken(gRes.token);
            setAdminUser(gRes.admin);
          } else {
            setAdminUser(null);
          }
        } catch {
          setAdminUser(null);
        }
      } else {
        setAdminUser(null);
      }
    } catch {
      setAdminUser(null);
    } finally {
      setAuthChecked(true);
    }
  };

  const refreshDashboardBadges = async () => {
    try {
      const dash = await adminApi.getDashboard();
      setUnreadNotifications(dash.live.unreadNotifications);
      setOpenReportsCount(dash.live.openReports);
    } catch {
      // Ignore badge error if session expired
    }
  };

  useEffect(() => {
    setOnUnauthorizedHandler(() => {
      setAdminToken(null);
      setAdminUser(null);
    });
    refreshAuthStatus();
    return () => setOnUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    onAuthStateChange?.(Boolean(adminUser));
    if (adminUser) {
      refreshDashboardBadges();
    }
  }, [adminUser, onAuthStateChange]);

  useEffect(() => {
    return onAuthStateChanged(auth, async (user) => {
      const isOwner = Boolean(
        user &&
          user.emailVerified &&
          user.email &&
          user.email.toLowerCase() === OWNER_FIREBASE_EMAIL
      );
      setCloudConnected(isOwner);
      if (isOwner && user && !adminUser && !autoGoogleLoginRef.current) {
        autoGoogleLoginRef.current = true;
        try {
          const idToken = await user.getIdToken();
          const gRes = await adminApi.loginWithGoogle(idToken);
          if (gRes.token && gRes.admin) {
            setAdminToken(gRes.token);
            setAdminUser(gRes.admin);
          }
        } catch {
          // Keep sign-in screen available if auto-exchange fails
        }
      }
    });
  }, [adminUser]);

  // Automatically restore local SQLite from permanent Cloud storage whenever owner opens Admin Panel with Google connected
  useEffect(() => {
    if (!adminUser || !cloudConnected || autoCloudInitRef.current) return;
    autoCloudInitRef.current = true;
    (async () => {
      setCloudBusy(true);
      setCloudHydrating(true);
      setCloudError(null);
      try {
        const initialized = await isCloudCatalogInitialized();
        const cloudResult = await syncLocalDbFromCloud();
        if (cloudResult.restored) {
          const extras: string[] = [];
          if (cloudResult.pushedPending > 0) {
            extras.push(`uploaded ${cloudResult.pushedPending} pending movie(s)`);
          }
          if (cloudResult.purged.deletedMovies > 0) {
            extras.push(`cleaned ${cloudResult.purged.deletedMovies} demo movies`);
          }
          if (cloudResult.purged.deletedSections > 0) {
            extras.push(`cleaned ${cloudResult.purged.deletedSections} removed section(s)`);
          }
          const suffix = extras.length > 0 ? ` (${extras.join(', ')})` : '';
          setPendingNotice(null);
          setCloudMessage(
            `Restored from Cloud: ${cloudResult.counts.movies} movies, ${cloudResult.counts.sections} sections, and ${cloudResult.counts.actors} actors${suffix}.`
          );
          setTimeout(() => setCloudMessage(null), 5500);
        } else if (!initialized) {
          const res = await pushCatalogSnapshotToCloud();
          setCloudMessage(
            `Cloud Sync initialized: ${res.movies} movies and ${res.sections} sections are now synced live across Preview and website.`
          );
          setSyncEpoch((prev) => prev + 1);
          onCatalogMutated();
          setTimeout(() => setCloudMessage(null), 5000);
        }
      } catch (err) {
        setCloudError(
          err instanceof Error ? err.message : 'Automatic Cloud restore failed. Click Cloud Sync to retry.'
        );
      } finally {
        setCloudHydrating(false);
        setCloudBusy(false);
      }
    })();
  }, [adminUser, cloudConnected, onCatalogMutated]);

  const handleLogout = async () => {
    try {
      await adminApi.logout();
    } catch {
      // Clear local memory token regardless
    }
    try {
      await signOutFirebase();
    } catch {
      // Ignore Firebase sign-out errors
    }
    autoCloudInitRef.current = false;
    autoGoogleLoginRef.current = false;
    setAdminToken(null);
    setAdminUser(null);
    setCloudConnected(false);
    setActiveSection('dashboard');
    setEditingMovie(null);
    refreshAuthStatus();
  };

  const handleSelectNav = (key: AdminSectionKey) => {
    if (key === 'add-movie') {
      setEditingMovie(null);
    }
    setActiveSection(key);
    setMobileNavOpen(false);
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#0e131f] flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-[#14b8a6] border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!adminUser) {
    return (
      <AdminAuthScreen
        siteName={siteSettings.site_name || 'Movies Seniflex'}
        onAuthenticated={(user) => {
          setAdminUser(user);
        }}
        onBackToStorefront={onBackToStorefront}
      />
    );
  }

  const perms = computeRolePermissions(adminUser.role);
  const currentNavMeta =
    SIDEBAR_ITEMS.find((item) => item.key === activeSection) || SIDEBAR_ITEMS[0];

  const renderSidebarLinks = (compact = false) => (
    <div className="flex flex-col h-full justify-between py-3">
      <nav aria-label="Admin navigation" className="space-y-0.5 px-2.5 overflow-y-auto">
        {SIDEBAR_ITEMS.map((item) => {
          const Icon = item.Icon;
          const isActive = activeSection === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => handleSelectNav(item.key)}
              title={compact ? item.label : undefined}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#14b8a6]/15 text-[#14b8a6] border border-[#14b8a6]/25'
                  : 'text-[#94a3b8] hover:text-[#f8fafc] hover:bg-white/[0.04] border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                {!compact && <span className="truncate">{item.label}</span>}
              </span>
              {!compact && item.key === 'reports' && openReportsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-rose-500 text-white text-[10px] font-bold tabular-nums">
                  {openReportsCount}
                </span>
              )}
              {!compact && item.key === 'notifications' && unreadNotifications > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-[#f5b915] text-[#0e131f] text-[10px] font-bold tabular-nums">
                  {unreadNotifications}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-2.5 pt-3 border-t border-white/10 space-y-1">
        <button
          type="button"
          onClick={handleLogout}
          title={compact ? 'Logout' : undefined}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-red-300 hover:bg-red-500/10 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
          {!compact && <span>Logout</span>}
        </button>
      </div>
    </div>
  );

  const renderSectionContent = () => {
    switch (activeSection) {
      case 'dashboard':
        return <AdminDashboardOverview onNavigate={handleSelectNav} />;
      case 'movies':
        return (
          <AdminMoviesTable
            canManageMovies={perms.canManageMovies}
            cloudConnected={cloudConnected}
            cloudBusy={cloudBusy}
            onConnectCloudSync={handleConnectCloudSync}
            onAddNew={() => {
              setEditingMovie(null);
              setPendingNotice(null);
              setActiveSection('add-movie');
            }}
            onEditMovie={(movie) => {
              setEditingMovie(movie);
              setPendingNotice(null);
              setActiveSection('add-movie');
            }}
            onCatalogMutated={onCatalogMutated}
          />
        );
      case 'add-movie':
        return (
          <AdminMovieForm
            editingMovie={editingMovie}
            canManageMovies={perms.canManageMovies}
            cloudConnected={cloudConnected}
            cloudBusy={cloudBusy}
            onConnectCloudSync={handleConnectCloudSync}
            onSaved={(result) => {
              setEditingMovie(null);
              onCatalogMutated();
              refreshDashboardBadges();
              const dupCount = Number(result?.syncedDuplicateCount || 0);
              const dupSuffix =
                dupCount > 0
                  ? ` (+${dupCount} matching ${dupCount === 1 ? 'copy' : 'copies'} in other sections)`
                  : '';
              if (result && !result.cloudSynced) {
                setPendingNotice({
                  tone: 'warning',
                  text: `"${result.title}"${dupSuffix} saved temporarily only! Connect Google Cloud Sync now so it does not disappear.`,
                });
              } else if (result?.title) {
                setPendingNotice({
                  tone: 'success',
                  text: `"${result.title}"${dupSuffix} saved permanently to Cloud and live site.`,
                });
                setTimeout(() => setPendingNotice(null), 5000);
              }
              setActiveSection('movies');
            }}
            onDeleted={() => {
              setEditingMovie(null);
              onCatalogMutated();
              refreshDashboardBadges();
              setActiveSection('movies');
            }}
            onCancel={() => {
              setEditingMovie(null);
              setActiveSection('movies');
            }}
          />
        );
      case 'user-info':
        return <AdminUserInfoView />;
      case 'homepage-sections':
        return <AdminHomepageSectionsManager onCatalogMutated={onCatalogMutated} />;
      case 'home-show-first':
        return <AdminHomeShowFirstView onCatalogMutated={onCatalogMutated} />;
      case 'ads':
        return (
          <AdminAdsManager
            siteSettings={siteSettings}
            onSettingsUpdated={onSettingsUpdated}
            onCatalogMutated={onCatalogMutated}
          />
        );
      case 'categories':
        return (
          <AdminTaxonomyManager
            mode="categories"
            canManage={perms.canManageTaxonomy}
            onCatalogMutated={onCatalogMutated}
          />
        );
      case 'genres':
        return (
          <AdminTaxonomyManager
            mode="genres"
            canManage={perms.canManageTaxonomy}
            onCatalogMutated={onCatalogMutated}
          />
        );
      case 'videos':
        return (
          <AdminVideoManager
            canManageVideos={perms.canManageVideos}
            onCatalogMutated={onCatalogMutated}
          />
        );
      case 'users':
        return <AdminUsersManager canModerateUsers={perms.canModerateUsersAndComments} />;
      case 'comments':
        return (
          <AdminEngagementViews
            section="comments"
            canModerate={perms.canModerateUsersAndComments}
          />
        );
      case 'watch-history':
        return (
          <AdminEngagementViews
            section="watch-history"
            canModerate={perms.canModerateUsersAndComments}
          />
        );
      case 'analytics':
        return <AdminAnalyticsView />;
      case 'reports':
        return (
          <AdminEngagementViews
            section="reports"
            canModerate={perms.canModerateUsersAndComments}
            onReportsChanged={refreshDashboardBadges}
          />
        );
      case 'notifications':
        return (
          <AdminEngagementViews
            section="notifications"
            canModerate={perms.canModerateUsersAndComments}
            onNotificationsChanged={refreshDashboardBadges}
          />
        );
      case 'admins':
        return (
          <AdminSecurityView
            currentAdmin={adminUser}
            canManageAdmins={perms.canManageAdminsAndSettings}
          />
        );
      case 'settings':
        return (
          <AdminSettingsView
            canManageSettings={perms.canManageAdminsAndSettings}
            onSettingsSaved={(next) => {
              onSettingsUpdated(next);
              onCatalogMutated();
            }}
          />
        );
    }
  };

  return (
    <div className="min-h-screen bg-[#0e131f] text-[#f8fafc] flex">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 sticky top-0 h-screen bg-[#131a29] border-r border-white/10 transition-all duration-200 ${
          sidebarCollapsed ? 'w-[70px]' : 'w-64'
        }`}
      >
        <div className="h-14 px-3.5 border-b border-white/10 flex items-center justify-between gap-2">
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2 min-w-0">
              <img
                src={sanitizeSafeImageSrc(siteSettings.site_logo, '/assets/logo-sm.jpg')}
                alt=""
                className="w-7 h-7 rounded-full object-cover bg-black shrink-0"
              />
              <span className="font-display text-sm font-bold text-[#f5b915] truncate">
                Seniflex Admin
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg text-[#94a3b8] hover:text-[#f8fafc] hover:bg-white/5 cursor-pointer mx-auto lg:mx-0"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">{renderSidebarLinks(sidebarCollapsed)}</div>
      </aside>

      {/* Mobile / Tablet Slide-over Sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-[#131a29] border-r border-white/10 flex flex-col h-full">
            <div className="h-14 px-4 border-b border-white/10 flex items-center justify-between">
              <span className="font-display text-sm font-bold text-[#f5b915]">
                Seniflex Admin
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation drawer"
                className="p-1.5 rounded-lg text-[#94a3b8] hover:text-[#f8fafc]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderSidebarLinks(false)}</div>
          </aside>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-[#131a29]/95 backdrop-blur-md border-b border-white/10 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open admin menu"
              className="lg:hidden p-1.5 rounded-lg bg-[#1b2436] text-[#f8fafc] cursor-pointer"
            >
              <Menu className="w-4 h-4" aria-hidden="true" />
            </button>

            <nav aria-label="Admin breadcrumb" className="flex items-center gap-1.5 text-xs truncate">
              <span className="text-[#94a3b8] hidden sm:inline">Movie Seniflex</span>
              <ChevronRight className="w-3.5 h-3.5 text-[#64748b] hidden sm:inline" aria-hidden="true" />
              <span className="font-semibold text-[#f8fafc] truncate">
                {activeSection === 'add-movie' && editingMovie
                  ? `Edit: ${editingMovie.title}`
                  : currentNavMeta.label}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={cloudBusy}
              onClick={() => handleConnectCloudSync()}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border text-[11px] sm:text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                cloudConnected
                  ? 'bg-[#14b8a6]/15 border-[#14b8a6]/35 text-[#14b8a6] hover:bg-[#14b8a6]/25'
                  : 'bg-[#f5b915]/15 border-[#f5b915]/40 text-[#f5b915] hover:bg-[#f5b915]/25'
              }`}
              title={
                cloudConnected
                  ? 'Click to refresh permanent data from Cloud into Admin Panel'
                  : 'Connect owner Google account so changes sync permanently across Preview & Live site'
              }
            >
              {cloudConnected ? (
                <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <CloudOff className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {cloudBusy
                  ? 'Syncing...'
                  : cloudConnected
                  ? 'Cloud Sync On'
                  : 'Connect Cloud Sync'}
              </span>
              <span className="sm:hidden">
                {cloudBusy ? 'Syncing...' : cloudConnected ? 'Synced' : 'Sync'}
              </span>
            </button>

            <div className="hidden sm:block text-right mr-1">
              <p className="text-xs font-semibold text-[#f8fafc] leading-tight">{adminUser.name}</p>
              <p className="text-[10px] text-[#14b8a6] uppercase tracking-wider">
                {adminUser.role.replace('_', ' ')}
              </p>
            </div>

            <button
              type="button"
              onClick={onBackToStorefront}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1b2436] hover:bg-[#1f293d] border border-white/10 text-xs font-semibold text-[#cbd5e1] cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#f5b915]" aria-hidden="true" />
              <span>Storefront</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto space-y-4">
          {!cloudConnected && (
            <div
              role="alert"
              className="rounded-xl bg-[#f5b915]/10 border border-[#f5b915]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 text-xs text-[#fde68a]">
                <CloudOff className="w-4 h-4 shrink-0 mt-0.5 text-[#f5b915]" aria-hidden="true" />
                <div>
                  <p className="font-bold text-[#f5b915]">
                    Cloud Sync is disconnected — new movies will NOT stay saved permanently
                  </p>
                  <p className="text-[11px] text-[#fde68a]/85 mt-0.5">
                    Sign in with your owner Google account so added movies save permanently to Cloud and appear on the live website.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={cloudBusy}
                onClick={() => handleConnectCloudSync()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#f5b915] hover:brightness-110 text-[#0e131f] text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{cloudBusy ? 'Connecting...' : 'Connect Google Sync'}</span>
              </button>
            </div>
          )}

          {pendingNotice && (
            <div
              role={pendingNotice.tone === 'warning' ? 'alert' : 'status'}
              className={`rounded-xl px-4 py-2.5 text-xs font-medium border flex items-center justify-between gap-2 ${
                pendingNotice.tone === 'warning'
                  ? 'bg-[#f5b915]/15 border-[#f5b915]/40 text-[#fde68a]'
                  : 'bg-[#14b8a6]/10 border-[#14b8a6]/30 text-[#5eead4]'
              }`}
            >
              <span>{pendingNotice.text}</span>
              <button
                type="button"
                onClick={() => setPendingNotice(null)}
                aria-label="Dismiss notice"
                className="p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {cloudMessage && (
            <div className="rounded-xl bg-[#14b8a6]/10 border border-[#14b8a6]/30 px-4 py-2.5 text-xs font-medium text-[#5eead4]">
              {cloudMessage}
            </div>
          )}

          {cloudError && (
            <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs font-medium text-red-300">
              {cloudError}
            </div>
          )}

          {cloudHydrating && activeSection !== 'add-movie' ? (
            <div className="rounded-xl bg-[#131a29] border border-white/10 p-10 flex flex-col items-center justify-center gap-3 text-center">
              <div className="w-7 h-7 rounded-full border-2 border-[#14b8a6] border-t-transparent animate-spin" />
              <p className="text-sm font-semibold text-[#f8fafc]">
                Syncing your permanent catalog from Cloud...
              </p>
              <p className="text-xs text-[#94a3b8]">
                Restoring all saved movies, sections, categories, genres, and settings.
              </p>
            </div>
          ) : (
            <div key={activeSection === 'add-movie' ? `add-movie-${editingMovie?.id || 'new'}` : `${activeSection}-${syncEpoch}`}>
              {renderSectionContent()}
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
