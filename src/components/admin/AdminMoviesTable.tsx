import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Film,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import {
  deleteMovieFromCloud,
  deleteMoviesBulkFromCloud,
  syncMoviesBulkStatusToCloud,
  waitForCloudOwnerConnection,
} from '../../lib/catalogSync';
import {
  clearPendingCloudMovieIds,
  getPendingCloudMovieIds,
  markMoviesPendingCloudSync,
} from '../../utils/movieCloudPayload';
import {
  AdminHomepageSection,
  AdminMovieItem,
  AdminMoviesResponse,
} from '../../types/admin';
import {
  sanitizeSafeImageSrc,
  summarizeMovieLinks,
} from '../../utils/adminLogic';
import { AdminConfirmDialog } from './AdminConfirmDialog';
import { AdminCsvImportModal } from './AdminCsvImportModal';

interface AdminMoviesTableProps {
  canManageMovies: boolean;
  cloudConnected?: boolean;
  cloudBusy?: boolean;
  onConnectCloudSync?: () => void;
  onAddNew: () => void;
  onEditMovie: (movie: AdminMovieItem) => void;
  onCatalogMutated: () => void;
}

export const AdminMoviesTable: React.FC<AdminMoviesTableProps> = ({
  canManageMovies,
  cloudConnected = true,
  cloudBusy = false,
  onConnectCloudSync,
  onAddNew,
  onEditMovie,
  onCatalogMutated,
}) => {
  const [data, setData] = useState<AdminMoviesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const moviesRequestRef = useRef(0);

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [language, setLanguage] = useState('');
  const [year, setYear] = useState('');
  const [status, setStatus] = useState('');
  const [linkStatus, setLinkStatus] = useState('');
  const [sectionFilter, setSectionFilter] = useState('');
  const [page, setPage] = useState(1);

  const [sections, setSections] = useState<AdminHomepageSection[]>([]);
  const [totalCatalogCount, setTotalCatalogCount] = useState<number>(0);
  const [deleteSectionId, setDeleteSectionId] = useState('');
  const [deleteSectionCount, setDeleteSectionCount] = useState<number | null>(null);
  const [sectionCountLoading, setSectionCountLoading] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectingAllMatching, setSelectingAllMatching] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminMovieItem | null>(null);
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [scopeDeleteConfirm, setScopeDeleteConfirm] = useState<
    null | { scope: 'all'; count: number } | { scope: 'section'; sectionId: string; sectionTitle: string; count: number }
  >(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [existingCatalogTitles, setExistingCatalogTitles] = useState<string[]>([]);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [actionWarning, setActionWarning] = useState<string | null>(null);

  const loadSections = async () => {
    try {
      const res = await adminApi.getSections();
      const loaded = res.sections || [];
      setSections(loaded);
      setDeleteSectionId((prev) => {
        if (prev && loaded.some((s) => s.id === prev)) return prev;
        return loaded[0]?.id || '';
      });
    } catch {
      // Sections filter is optional fallback if unavailable
    }
  };

  const refreshTotalCatalogCount = async () => {
    if (!canManageMovies) return;
    try {
      const res = await adminApi.deleteMoviesByScope({ scope: 'all', dryRun: true });
      setTotalCatalogCount(res.count);
    } catch {
      // Non-fatal preview count
    }
  };

  const refreshDeleteSectionCount = async (targetSectionId: string) => {
    if (!canManageMovies || !targetSectionId) {
      setDeleteSectionCount(null);
      return;
    }
    setSectionCountLoading(true);
    try {
      const res = await adminApi.deleteMoviesByScope({
        scope: 'section',
        sectionId: targetSectionId,
        dryRun: true,
      });
      setDeleteSectionCount(res.count);
    } catch {
      setDeleteSectionCount(null);
    } finally {
      setSectionCountLoading(false);
    }
  };

  const loadMovies = async () => {
    const reqId = ++moviesRequestRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getMovies({
        search,
        category,
        language,
        year,
        status,
        linkStatus,
        section: sectionFilter,
        page,
        pageSize: 8,
      });
      if (reqId !== moviesRequestRef.current) return;
      setData(res);
      setSelectedIds([]);
      if (!search && !category && !language && !year && !status && !linkStatus && !sectionFilter) {
        setTotalCatalogCount(res.total);
      }
    } catch (err) {
      if (reqId !== moviesRequestRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load movies.');
    } finally {
      if (reqId === moviesRequestRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    void loadSections();
    void refreshTotalCatalogCount();
  }, []);

  useEffect(() => {
    void loadMovies();
  }, [search, category, language, year, status, linkStatus, sectionFilter, page]);

  useEffect(() => {
    void refreshDeleteSectionCount(deleteSectionId);
  }, [deleteSectionId, totalCatalogCount]);

  const toggleSelectAll = () => {
    if (!data) return;
    if (selectedIds.length === data.items.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(data.items.map((m) => m.id));
    }
  };

  const handleSelectAllMatching = async () => {
    if (!data || selectingAllMatching) return;
    setSelectingAllMatching(true);
    setError(null);
    try {
      const allMatching = await adminApi.getMovies({
        search,
        category,
        language,
        year,
        status,
        linkStatus,
        section: sectionFilter,
        page: 1,
        pageSize: 500,
      });
      setSelectedIds((allMatching.items || []).map((m) => m.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to select matching movies.');
    } finally {
      setSelectingAllMatching(false);
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleBulkAction = async (action: 'publish' | 'draft' | 'delete') => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    setError(null);
    setActionWarning(null);
    setImportNotice(null);
    setDialogError(null);
    try {
      await adminApi.bulkMovies(selectedIds, action);
      if (action === 'delete') {
        clearPendingCloudMovieIds(selectedIds);
      }
      const connected = await waitForCloudOwnerConnection();
      if (connected) {
        if (action === 'delete') {
          await deleteMoviesBulkFromCloud(selectedIds);
        } else {
          await syncMoviesBulkStatusToCloud(
            selectedIds,
            action === 'publish' ? 'published' : 'draft'
          );
          clearPendingCloudMovieIds(selectedIds);
        }
      } else if (action === 'delete') {
        setActionWarning(
          `Deleted ${selectedIds.length} movie(s) locally only — connect Cloud Sync to delete them permanently from Cloud.`
        );
      } else {
        markMoviesPendingCloudSync(selectedIds);
        setActionWarning(
          `Updated ${selectedIds.length} movie(s) locally — connect Cloud Sync to persist changes permanently.`
        );
      }
      setBulkDeleteConfirmOpen(false);
      await loadMovies();
      await refreshTotalCatalogCount();
      await refreshDeleteSectionCount(deleteSectionId);
      onCatalogMutated();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bulk action failed.';
      setError(msg);
      setDialogError(msg);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleScopeDeleteConfirmed = async () => {
    if (!scopeDeleteConfirm) return;
    setBulkBusy(true);
    setError(null);
    setActionWarning(null);
    setImportNotice(null);
    setDialogError(null);
    try {
      const res = await adminApi.deleteMoviesByScope(
        scopeDeleteConfirm.scope === 'all'
          ? { scope: 'all' }
          : { scope: 'section', sectionId: scopeDeleteConfirm.sectionId }
      );
      if (res.ids.length > 0) {
        clearPendingCloudMovieIds(res.ids);
      }
      const connected = await waitForCloudOwnerConnection();
      if (connected && res.ids.length > 0) {
        await deleteMoviesBulkFromCloud(res.ids);
        setImportNotice(
          scopeDeleteConfirm.scope === 'all'
            ? `Deleted all ${res.count} movie(s) from database and Cloud.`
            : `Deleted ${res.count} movie(s) from "${scopeDeleteConfirm.sectionTitle}" (database and Cloud).`
        );
      } else if (!connected && res.ids.length > 0) {
        setActionWarning(
          `Deleted ${res.count} movie(s) locally only — connect Cloud Sync to delete them from Cloud as well.`
        );
      } else {
        setImportNotice('No matching movies remained to delete.');
      }
      setScopeDeleteConfirm(null);
      setPage(1);
      await loadMovies();
      await refreshTotalCatalogCount();
      await refreshDeleteSectionCount(deleteSectionId);
      onCatalogMutated();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete movies.';
      setError(msg);
      setDialogError(msg);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!deleteTarget) return;
    setBulkBusy(true);
    setError(null);
    setActionWarning(null);
    setDialogError(null);
    try {
      await adminApi.deleteMovie(deleteTarget.id);
      clearPendingCloudMovieIds([deleteTarget.id]);
      if (await waitForCloudOwnerConnection()) {
        await deleteMovieFromCloud(deleteTarget.id);
      } else {
        setActionWarning(
          `Deleted "${deleteTarget.title}" locally only — connect Cloud Sync to remove it from Cloud.`
        );
      }
      setDeleteTarget(null);
      await loadMovies();
      await refreshTotalCatalogCount();
      await refreshDeleteSectionCount(deleteSectionId);
      onCatalogMutated();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete movie.';
      setError(msg);
      setDialogError(msg);
    } finally {
      setBulkBusy(false);
    }
  };

  const formatAddedDate = (addedAt: number, createdAt: string) => {
    const str = String(addedAt || '');
    if (/^\d{8}$/.test(str)) {
      return `${str.slice(0, 4)}-${str.slice(4, 6)}-${str.slice(6, 8)}`;
    }
    return createdAt.slice(0, 10);
  };

  return (
    <div className="space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#f8fafc]">All Movies</h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#94a3b8] tabular-nums">
            <span>
              {!data
                ? 'Loading catalog...'
                : sectionFilter
                ? `${data.total} movie${data.total === 1 ? '' : 's'} in "${
                    sections.find((s) => s.id === sectionFilter)?.title || sectionFilter
                  }"`
                : `${data.total} catalog entries in database`}
            </span>
            {sectionFilter && (
              <button
                type="button"
                onClick={() => {
                  setSectionFilter('');
                  setPage(1);
                }}
                className="text-[11px] font-semibold text-[#14b8a6] hover:underline cursor-pointer"
              >
                Show all
              </button>
            )}
          </div>
        </div>

        {canManageMovies && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                setImportNotice(null);
                try {
                  const full = await adminApi.getMovies({ pageSize: 500 });
                  setExistingCatalogTitles((full.items || []).map((m) => m.title));
                } catch {
                  setExistingCatalogTitles((data?.items || []).map((m) => m.title));
                }
                setCsvImportOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1b2436] hover:bg-[#233048] border border-white/15 text-xs font-bold text-[#f8fafc] cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-[#f5b915]" aria-hidden="true" />
              <span>Import CSV</span>
            </button>

            <button
              type="button"
              onClick={onAddNew}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#14b8a6] hover:brightness-110 text-xs font-bold text-[#0e131f] cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add New Movie</span>
            </button>
          </div>
        )}
      </div>

      {importNotice && (
        <div className="rounded-xl bg-[#14b8a6]/10 border border-[#14b8a6]/30 px-4 py-2.5 text-xs font-medium text-[#5eead4]">
          {importNotice}
        </div>
      )}

      {actionWarning && (
        <div
          role="alert"
          className="rounded-xl bg-[#f5b915]/10 border border-[#f5b915]/40 px-4 py-2.5 text-xs font-medium text-[#fde68a]"
        >
          {actionWarning}
        </div>
      )}

      {(() => {
        const pendingIds = getPendingCloudMovieIds();
        if (pendingIds.length === 0) return null;
        return (
          <div
            role="alert"
            className="rounded-xl bg-[#f5b915]/10 border border-[#f5b915]/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#fde68a]"
          >
            <span>
              <strong className="text-[#f5b915]">{pendingIds.length}</strong>{' '}
              movie{pendingIds.length === 1 ? ' is' : 's are'} waiting to sync permanently to Cloud.
            </span>
            {onConnectCloudSync && (
              <button
                type="button"
                disabled={cloudBusy}
                onClick={onConnectCloudSync}
                className="px-3 py-1.5 rounded-lg bg-[#f5b915] hover:brightness-110 text-[#0e131f] font-bold cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                {cloudBusy ? 'Syncing...' : cloudConnected ? 'Sync Now' : 'Connect & Sync'}
              </button>
            )}
          </div>
        );
      })()}

      {/* Filters Bar */}
      <div className="rounded-xl bg-[#131a29] border border-white/10 p-3.5 space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative sm:col-span-2">
            <Search className="w-4 h-4 text-[#64748b] absolute left-3 top-2.5" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search title, cast, director..."
              aria-label="Search movies table"
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] pl-9 pr-3 py-2 text-xs text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by link status"
            value={linkStatus}
            onChange={(e) => {
              setLinkStatus(e.target.value);
              setPage(1);
            }}
            className="rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
          >
            <option value="">All Links</option>
            <option value="has-any">Has Any Link Added</option>
            <option value="has-stream">Has Stream Link</option>
            <option value="has-download">Has Download Link</option>
            <option value="has-both">Stream + Download</option>
            <option value="no-links">No Links Added Yet</option>
          </select>

          <select
            aria-label="Filter by homepage section"
            value={sectionFilter}
            onChange={(e) => {
              const nextSection = e.target.value;
              setSectionFilter(nextSection);
              if (nextSection) {
                setDeleteSectionId(nextSection);
              }
              setPage(1);
            }}
            className="rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
          >
            <option value="">All Sections</option>
            {sections.map((sec) => (
              <option key={sec.id} value={sec.id}>
                {sec.title}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <select
            aria-label="Filter by category"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
          >
            <option value="">All Categories</option>
            {data?.filterOptions.categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by language"
            value={language}
            onChange={(e) => {
              setLanguage(e.target.value);
              setPage(1);
            }}
            className="rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
          >
            <option value="">All Languages</option>
            {data?.filterOptions.languages.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by release year"
            value={year}
            onChange={(e) => {
              setYear(e.target.value);
              setPage(1);
            }}
            className="rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
          >
            <option value="">All Years</option>
            {data?.filterOptions.years.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by publish status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
          >
            <option value="">All Statuses</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
          </select>
        </div>
      </div>

      {/* Delete Section / Delete All Controls */}
      {canManageMovies && (
        <div className="rounded-xl bg-[#131a29] border border-red-500/20 px-3.5 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-red-300 whitespace-nowrap">
              Delete Section
            </span>
            <select
              aria-label="Select section for bulk delete"
              value={deleteSectionId}
              onChange={(e) => {
                const nextSection = e.target.value;
                setDeleteSectionId(nextSection);
                setSectionFilter(nextSection);
                setSearch('');
                setCategory('');
                setLanguage('');
                setYear('');
                setStatus('');
                setLinkStatus('');
                setPage(1);
              }}
              className="rounded-lg bg-[#0e131f] border border-white/10 px-3 py-1.5 text-xs text-[#f8fafc] focus:outline-none focus:border-red-400 min-w-[190px]"
            >
              {sections.length === 0 ? (
                <option value="">No sections available</option>
              ) : (
                sections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {sec.title}
                  </option>
                ))
              )}
            </select>
            <span className="text-[11px] text-[#94a3b8] tabular-nums whitespace-nowrap">
              {sectionCountLoading
                ? 'Counting...'
                : deleteSectionCount === null
                ? ''
                : `${deleteSectionCount} movie${deleteSectionCount === 1 ? '' : 's'}`}
            </span>
            <button
              type="button"
              disabled={bulkBusy || !deleteSectionId || !deleteSectionCount}
              onClick={() => {
                const sec = sections.find((s) => s.id === deleteSectionId);
                if (!sec || !deleteSectionCount) return;
                setDialogError(null);
                setScopeDeleteConfirm({
                  scope: 'section',
                  sectionId: sec.id,
                  sectionTitle: sec.title,
                  count: deleteSectionCount,
                });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600/15 hover:bg-red-600 border border-red-500/40 text-xs font-bold text-red-200 hover:text-white cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Delete Section Movies</span>
            </button>
          </div>

          <button
            type="button"
            disabled={bulkBusy || totalCatalogCount === 0}
            onClick={() => {
              setDialogError(null);
              setScopeDeleteConfirm({
                scope: 'all',
                count: totalCatalogCount,
              });
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600/90 hover:bg-red-600 text-xs font-bold text-white cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="tabular-nums">Delete All Movies ({totalCatalogCount})</span>
          </button>
        </div>
      )}

      {/* Bulk Actions Toolbar */}
      {selectedIds.length > 0 && canManageMovies && (
        <div className="rounded-xl bg-[#162033] border border-[#14b8a6]/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-semibold text-[#f8fafc] tabular-nums">
              {selectedIds.length} movie(s) selected
            </span>
            {data && data.total > selectedIds.length && (
              <button
                type="button"
                disabled={selectingAllMatching || bulkBusy}
                onClick={handleSelectAllMatching}
                className="text-xs font-bold text-[#14b8a6] hover:underline cursor-pointer disabled:opacity-50"
              >
                {selectingAllMatching
                  ? 'Selecting...'
                  : `Select all ${data.total} matching`}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkAction('publish')}
              className="px-3 py-1.5 rounded-lg bg-[#14b8a6] text-[#0e131f] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Publish Selected
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkAction('draft')}
              className="px-3 py-1.5 rounded-lg bg-[#1b2436] hover:bg-[#1f293d] border border-white/10 text-xs font-semibold text-[#cbd5e1] cursor-pointer disabled:opacity-50"
            >
              Move to Draft
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => {
                setDialogError(null);
                setBulkDeleteConfirmOpen(true);
              }}
              className="px-3 py-1.5 rounded-lg bg-red-600/85 hover:bg-red-600 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
            >
              Delete Selected
            </button>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Movies Data Table */}
      <div className="rounded-xl bg-[#131a29] border border-white/10 overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-11 rounded bg-[#1b2436] animate-pulse" />
            ))}
          </div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Film className="w-8 h-8 text-[#64748b] mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#f8fafc]">No movies match these filters</p>
            <p className="text-xs text-[#94a3b8]">
              Clear your search or filters, or add a new movie to the catalog.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-[#94a3b8] bg-[#0e131f]/60">
                  <th className="py-3 px-3 w-9">
                    <input
                      type="checkbox"
                      aria-label="Select all movies on page"
                      checked={data.items.length > 0 && selectedIds.length === data.items.length}
                      onChange={toggleSelectAll}
                      className="rounded border-white/20 bg-[#0e131f] accent-[#14b8a6]"
                    />
                  </th>
                  <th className="py-3 px-3">Movie</th>
                  <th className="py-3 px-3">Year</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3">Language</th>
                  <th className="py-3 px-3">Links Added</th>
                  <th className="py-3 px-3">Publish Status</th>
                  <th className="py-3 px-3 text-right">Views</th>
                  <th className="py-3 px-3">Date Added</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {data.items.map((movie) => (
                  <tr key={movie.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-2.5 px-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${movie.title}`}
                        checked={selectedIds.includes(movie.id)}
                        onChange={() => toggleSelectOne(movie.id)}
                        className="rounded border-white/20 bg-[#0e131f] accent-[#14b8a6]"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2.5 min-w-[200px]">
                        {sanitizeSafeImageSrc(movie.posterUrl) ? (
                          <img
                            src={sanitizeSafeImageSrc(movie.posterUrl)}
                            alt=""
                            className="w-8 h-11 rounded object-cover bg-[#0e131f] shrink-0"
                          />
                        ) : (
                          <div className="w-8 h-11 rounded bg-[#0e131f] border border-white/10 flex items-center justify-center shrink-0">
                            <Film className="w-3.5 h-3.5 text-[#64748b]" aria-hidden="true" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="font-semibold text-[#f8fafc] truncate max-w-[220px]">
                            {movie.title}
                          </p>
                          <p className="text-[11px] text-[#64748b] truncate max-w-[220px]">
                            {movie.genres.slice(0, 3).join(' · ')}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-[#cbd5e1] tabular-nums">{movie.releaseYear}</td>
                    <td className="py-2.5 px-3 text-[#cbd5e1] max-w-[140px] truncate">
                      {movie.categories[0] || 'Movies'}
                    </td>
                    <td className="py-2.5 px-3 text-[#cbd5e1] whitespace-nowrap">
                      {movie.languageLabel}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {(() => {
                        const links = summarizeMovieLinks(movie.videos);
                        if (links.mode === 'none') {
                          return (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#94a3b8]">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#64748b]" />
                                No Links Yet
                              </span>
                              <p className="text-[10px] text-[#64748b]">Add manually</p>
                            </div>
                          );
                        }
                        return (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {links.hasStream && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#14b8a6]/15 border border-[#14b8a6]/30 text-[10px] font-bold text-[#5eead4]">
                                  <Play className="w-2.5 h-2.5" aria-hidden="true" />
                                  <span>
                                    Stream{links.streamCount > 1 ? ` (${links.streamCount})` : ''}
                                  </span>
                                </span>
                              )}
                              {links.hasDownload && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#f5b915]/15 border border-[#f5b915]/30 text-[10px] font-bold text-[#fde68a]">
                                  <Download className="w-2.5 h-2.5" aria-hidden="true" />
                                  <span>
                                    Download{links.downloadCount > 1 ? ` (${links.downloadCount})` : ''}
                                  </span>
                                </span>
                              )}
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-medium ${
                                movie.videoStatus === 'healthy'
                                  ? 'text-[#16a34a]'
                                  : movie.videoStatus === 'broken'
                                  ? 'text-red-400'
                                  : 'text-[#f5b915]'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  movie.videoStatus === 'healthy'
                                    ? 'bg-[#16a34a]'
                                    : movie.videoStatus === 'broken'
                                    ? 'bg-red-400'
                                    : 'bg-[#f5b915]'
                                }`}
                              />
                              {movie.videoStatus === 'healthy'
                                ? 'Healthy'
                                : movie.videoStatus === 'broken'
                                ? 'Broken Link'
                                : 'Checking'}
                            </span>
                          </div>
                        );
                      })()}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          movie.publishStatus === 'published'
                            ? 'text-[#14b8a6]'
                            : 'text-[#f5b915]'
                        }`}
                      >
                        {movie.publishStatus === 'published' ? 'Published' : 'Draft'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right text-[#cbd5e1] tabular-nums">
                      {movie.viewsCount.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-[#94a3b8] tabular-nums whitespace-nowrap">
                      {formatAddedDate(movie.addedAt, movie.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {canManageMovies ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onEditMovie(movie)}
                            aria-label={`Edit ${movie.title}`}
                            className="p-1.5 rounded-lg bg-[#1b2436] hover:bg-[#233048] text-[#cbd5e1] hover:text-[#f8fafc] cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDialogError(null);
                              setDeleteTarget(movie);
                            }}
                            aria-label={`Delete ${movie.title}`}
                            className="p-1.5 rounded-lg bg-[#1b2436] hover:bg-red-600/20 text-[#94a3b8] hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-[#64748b]">Read-only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        {data && data.totalPages > 1 && (
          <div className="border-t border-white/10 px-4 py-3 flex items-center justify-between text-xs text-[#94a3b8]">
            <span className="tabular-nums">
              Page {data.page} of {data.totalPages} ({data.total} total)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={data.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="p-1.5 rounded-lg bg-[#1b2436] border border-white/10 text-[#cbd5e1] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={data.page >= data.totalPages}
                onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
                aria-label="Next page"
                className="p-1.5 rounded-lg bg-[#1b2436] border border-white/10 text-[#cbd5e1] disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>

      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Movie"
        description={
          deleteTarget
            ? `Permanently delete "${deleteTarget.title}" and all linked video sources from the database?`
            : ''
        }
        confirmLabel="Delete Movie"
        busy={bulkBusy}
        error={dialogError}
        onConfirm={handleDeleteConfirmed}
        onCancel={() => {
          setDeleteTarget(null);
          setDialogError(null);
        }}
      />

      <AdminConfirmDialog
        open={bulkDeleteConfirmOpen}
        title="Delete Selected Movies"
        description={`Permanently delete ${selectedIds.length} selected movie(s) from the catalog? This action cannot be undone.`}
        confirmLabel="Delete Selected"
        busy={bulkBusy}
        error={dialogError}
        onConfirm={() => handleBulkAction('delete')}
        onCancel={() => {
          setBulkDeleteConfirmOpen(false);
          setDialogError(null);
        }}
      />

      <AdminConfirmDialog
        open={Boolean(scopeDeleteConfirm)}
        title={
          scopeDeleteConfirm?.scope === 'all'
            ? 'Delete ALL Movies'
            : 'Delete Section Movies'
        }
        description={
          scopeDeleteConfirm?.scope === 'all'
            ? `Permanently delete ALL ${scopeDeleteConfirm.count} movies and all linked video sources from the database and Cloud? This cannot be undone.`
            : scopeDeleteConfirm
            ? `Permanently delete all ${scopeDeleteConfirm.count} movie(s) in section "${scopeDeleteConfirm.sectionTitle}" from the database and Cloud? This cannot be undone.`
            : ''
        }
        confirmLabel={
          scopeDeleteConfirm?.scope === 'all'
            ? 'Delete All Movies'
            : 'Delete Section Movies'
        }
        busy={bulkBusy}
        error={dialogError}
        onConfirm={handleScopeDeleteConfirmed}
        onCancel={() => {
          setScopeDeleteConfirm(null);
          setDialogError(null);
        }}
      />

      <AdminCsvImportModal
        open={csvImportOpen}
        existingTitles={existingCatalogTitles}
        availableSections={sections}
        onClose={() => setCsvImportOpen(false)}
        onImported={(count, cloudSynced) => {
          setImportNotice(
            cloudSynced === false
              ? `Imported ${count} movie${count === 1 ? '' : 's'} locally ONLY — connect Google Cloud Sync to save them permanently.`
              : `Imported ${count} movie${count === 1 ? '' : 's'} from CSV and synced permanently to Cloud.`
          );
          setPage(1);
          void loadMovies();
          void refreshTotalCatalogCount();
          void refreshDeleteSectionCount(deleteSectionId);
          onCatalogMutated();
        }}
      />
    </div>
  );
};
