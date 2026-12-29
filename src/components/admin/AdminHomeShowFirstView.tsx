import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Film,
  Pin,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import {
  syncSectionToCloud,
  waitForCloudOwnerConnection,
} from '../../lib/catalogSync';
import { AdminHomepageSection, AdminMovieItem } from '../../types/admin';
import {
  matchesHomepageSection,
  sanitizeSafeImageSrc,
  summarizeMovieLinks,
} from '../../utils/adminLogic';
import { HOMEPAGE_SECTIONS_BEFORE_ACTORS_LIMIT } from '../../utils/catalogLogic';
import {
  arraysEqual,
  movePinnedMovieId,
  togglePinnedMovieId,
} from '../../utils/welcomeNoticeLogic';

interface AdminHomeShowFirstViewProps {
  onCatalogMutated: () => void;
}

const MAX_PINNED_MOVIES = 60;

export const AdminHomeShowFirstView: React.FC<AdminHomeShowFirstViewProps> = ({
  onCatalogMutated,
}) => {
  const [sections, setSections] = useState<AdminHomepageSection[]>([]);
  const [moviesList, setMoviesList] = useState<AdminMovieItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftIds, setDraftIds] = useState<string[]>([]);
  const [movieSearch, setMovieSearch] = useState('');
  const [pickerScope, setPickerScope] = useState<'matching' | 'all'>('matching');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async (preserveSectionId?: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const [secRes, movRes] = await Promise.all([
        adminApi.getSections(),
        adminApi.getMovies({ pageSize: 500 }),
      ]);
      const loadedSections = (secRes.sections || []).slice().sort((a, b) => a.sortOrder - b.sortOrder);
      setSections(loadedSections);
      setMoviesList(movRes.items || []);

      const targetId = preserveSectionId || selectedId || loadedSections[0]?.id || null;
      const target = loadedSections.find((s) => s.id === targetId) || loadedSections[0] || null;
      setSelectedId(target?.id || null);
      setDraftIds(target ? [...(target.movieIds || [])] : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load homepage sections.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const flash = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3200);
  };

  const selectedSection = useMemo(
    () => sections.find((s) => s.id === selectedId) || null,
    [sections, selectedId]
  );

  const movieById = useMemo(
    () => new Map(moviesList.map((m) => [m.id, m])),
    [moviesList]
  );

  const isDirty = useMemo(() => {
    if (!selectedSection) return false;
    return !arraysEqual(draftIds, selectedSection.movieIds || []);
  }, [draftIds, selectedSection]);

  const handleSelectSection = (sec: AdminHomepageSection) => {
    setSelectedId(sec.id);
    setDraftIds([...(sec.movieIds || [])]);
    setError(null);
    setFeedback(null);
  };

  const sectionMatchingIds = useMemo(() => {
    const matched = new Set<string>();
    if (!selectedSection) return matched;
    const rule = {
      id: selectedSection.id,
      ruleType: selectedSection.ruleType,
      ruleValue: selectedSection.ruleValue,
      movieIds: [] as string[],
    };
    for (const m of moviesList) {
      const hasStream = summarizeMovieLinks(m.videos).hasStream;
      if (
        matchesHomepageSection(
          {
            id: m.id,
            sections: m.sections || [],
            categories: m.categories || [],
            genres: m.genres || [],
            hasStream,
          },
          rule
        )
      ) {
        matched.add(m.id);
      }
    }
    return matched;
  }, [moviesList, selectedSection]);

  const filteredMovies = useMemo(() => {
    const q = movieSearch.trim().toLowerCase();
    const useMatchingFilter =
      pickerScope === 'matching' &&
      selectedSection &&
      selectedSection.ruleType !== 'manual' &&
      selectedSection.ruleType !== 'all-recent' &&
      sectionMatchingIds.size > 0;

    return moviesList.filter((m) => {
      if (useMatchingFilter && !sectionMatchingIds.has(m.id)) {
        return false;
      }
      if (q) {
        const hay = `${m.title} ${m.releaseYear} ${m.languageLabel} ${(m.cast || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [moviesList, movieSearch, pickerScope, selectedSection, sectionMatchingIds]);

  const handleSave = async () => {
    if (!selectedSection) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const validIds = draftIds.filter((id) => id.trim().length > 0).slice(0, MAX_PINNED_MOVIES);
      await adminApi.updateSection(selectedSection.id, { movieIds: validIds });
      const updatedSection: AdminHomepageSection = { ...selectedSection, movieIds: validIds };

      let cloudSynced = false;
      try {
        const ready = await waitForCloudOwnerConnection();
        if (ready) {
          await syncSectionToCloud(updatedSection);
          cloudSynced = true;
        }
      } catch (cloudErr) {
        console.warn('Section cloud sync warning:', cloudErr);
      }

      setSections((prev) =>
        prev.map((s) => (s.id === updatedSection.id ? updatedSection : s))
      );
      setDraftIds([...(updatedSection.movieIds || [])]);
      onCatalogMutated();
      flash(
        cloudSynced
          ? `Saved ${validIds.length} priority movie(s) for "${updatedSection.title}" and synced to live site.`
          : `Saved ${validIds.length} priority movie(s) for "${updatedSection.title}". Connect Cloud Sync to persist across restarts.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save show-first movie order.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-20 rounded-xl bg-[#131a29] border border-white/10 animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 h-80 rounded-xl bg-[#131a29] border border-white/10 animate-pulse" />
          <div className="lg:col-span-8 h-80 rounded-xl bg-[#131a29] border border-white/10 animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Pin className="w-5 h-5 text-[#14b8a6]" aria-hidden="true" />
            <h1 className="font-display text-xl font-bold text-[#f8fafc] tracking-tight">
              HOME SHOW FIRST
            </h1>
          </div>
          <p className="text-xs text-[#94a3b8] mt-1">
            Choose which movies appear first in every homepage section — including Recently Added, Hollywood, Bollywood, South Indian & Regional, and any new section you add later.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadAll(selectedId)}
          disabled={loading || saving}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1b2436] hover:bg-[#1f293d] border border-white/10 text-xs font-semibold text-[#cbd5e1] cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className="rounded-xl bg-[#14b8a6]/10 border border-[#14b8a6]/30 px-4 py-2.5 text-xs font-medium text-[#5eead4] flex items-center gap-2"
        >
          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs font-medium text-red-300 flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {sections.length === 0 ? (
        <div className="rounded-xl bg-[#131a29] border border-white/10 p-10 text-center space-y-2">
          <Film className="w-8 h-8 text-[#64748b] mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-[#f8fafc]">No homepage sections found</p>
          <p className="text-xs text-[#94a3b8]">
            Create sections inside Homepage Sections first, then return here to pin movies to the front.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: All Homepage Sections */}
          <aside className="lg:col-span-4 rounded-xl bg-[#131a29] border border-white/10 overflow-hidden">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#cbd5e1]">
                Homepage Sections ({sections.length})
              </h2>
              <span className="text-[10px] text-[#64748b]">Auto-includes new</span>
            </div>

            <div className="divide-y divide-white/[0.06] max-h-[600px] overflow-y-auto">
              {sections.map((sec, idx) => {
                const isSelected = sec.id === selectedId;
                const pinnedCount = isSelected ? draftIds.length : (sec.movieIds || []).length;
                const placementLabel =
                  idx < HOMEPAGE_SECTIONS_BEFORE_ACTORS_LIMIT
                    ? 'Above Actors'
                    : 'Below Actors';
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => handleSelectSection(sec)}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer flex items-start justify-between gap-2.5 ${
                      isSelected
                        ? 'bg-[#14b8a6]/12 border-l-2 border-l-[#14b8a6]'
                        : 'hover:bg-white/[0.03] border-l-2 border-l-transparent'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-mono text-[#64748b]">
                          #{idx + 1}
                        </span>
                        <p
                          className={`text-xs font-bold truncate ${
                            isSelected ? 'text-[#14b8a6]' : 'text-[#f8fafc]'
                          }`}
                        >
                          {sec.title}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="text-[#94a3b8]">{placementLabel}</span>
                        <span className="text-[#475569]">•</span>
                        <span className="text-[#94a3b8] capitalize">
                          {sec.ruleType === 'all-recent' ? 'All Recent' : sec.ruleType}
                        </span>
                        {!sec.isActive && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 font-semibold">
                            Hidden
                          </span>
                        )}
                      </div>
                    </div>

                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                        pinnedCount > 0
                          ? 'bg-[#f5b915]/20 text-[#f5b915]'
                          : 'bg-white/5 text-[#64748b]'
                      }`}
                    >
                      {pinnedCount} pinned
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Right: Priority Queue + Movie Picker */}
          {selectedSection && (
            <div className="lg:col-span-8 space-y-4">
              {/* Action bar */}
              <div className="rounded-xl bg-[#131a29] border border-white/10 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-base font-bold text-[#f8fafc] truncate">
                      {selectedSection.title}
                    </h2>
                    {isDirty && (
                      <span className="px-2 py-0.5 rounded bg-[#f5b915]/20 text-[#f5b915] text-[10px] font-bold">
                        Unsaved changes
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#94a3b8] mt-0.5">
                    Movies listed in the queue below appear FIRST (#1, #2, #3...) in this row, followed by the rest of the matching movies automatically.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {draftIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setDraftIds([])}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-red-500/15 text-xs font-semibold text-[#cbd5e1] hover:text-red-300 border border-white/10 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Clear All</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#14b8a6] hover:brightness-110 text-xs font-bold text-[#0e131f] cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {saving ? 'Saving...' : `Save Order (${draftIds.length})`}
                    </span>
                  </button>
                </div>
              </div>

              {/* Show First Queue */}
              <section className="rounded-xl bg-[#131a29] border border-white/10 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-xs font-bold uppercase tracking-wider text-[#f5b915]">
                    Show First Queue ({draftIds.length}/{MAX_PINNED_MOVIES})
                  </h3>
                  <span className="text-[11px] text-[#64748b]">
                    Use arrows to reorder
                  </span>
                </div>

                {draftIds.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-white/15 bg-[#0e131f]/60 px-4 py-5 text-center text-xs text-[#94a3b8]">
                    No movies pinned yet for <strong className="text-[#f8fafc]">{selectedSection.title}</strong>. Click any movie below to show it first on the homepage.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1">
                    {draftIds.map((movieId, idx) => {
                      const mov = movieById.get(movieId);
                      return (
                        <div
                          key={movieId}
                          className="flex items-center gap-2.5 p-2 rounded-lg bg-[#0e131f] border border-[#f5b915]/25"
                        >
                          <span className="w-6 h-6 rounded bg-[#f5b915] text-[#0e131f] text-[11px] font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                            {idx + 1}
                          </span>
                          <img
                            src={sanitizeSafeImageSrc(
                              mov?.posterUrl || '',
                              '/assets/logo-sm.jpg'
                            )}
                            alt=""
                            className="w-8 h-11 rounded object-cover bg-black shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-[#f8fafc] truncate">
                              {mov?.title || `Movie (${movieId})`}
                            </p>
                            <p className="text-[10px] text-[#94a3b8] truncate">
                              {mov ? `${mov.releaseYear} · ${mov.languageLabel || mov.quality}` : 'Missing from local list'}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setDraftIds((prev) => movePinnedMovieId(prev, idx, -1))
                              }
                              disabled={idx === 0}
                              aria-label={`Move ${mov?.title || movieId} up`}
                              className="p-1 rounded bg-white/5 hover:bg-white/10 text-[#cbd5e1] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDraftIds((prev) => movePinnedMovieId(prev, idx, 1))
                              }
                              disabled={idx === draftIds.length - 1}
                              aria-label={`Move ${mov?.title || movieId} down`}
                              className="p-1 rounded bg-white/5 hover:bg-white/10 text-[#cbd5e1] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDraftIds((prev) => prev.filter((id) => id !== movieId))
                              }
                              aria-label={`Remove ${mov?.title || movieId} from show first`}
                              className="p-1 rounded bg-white/5 hover:bg-red-500/20 text-[#94a3b8] hover:text-red-300 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Movie Picker */}
              <section className="rounded-xl bg-[#131a29] border border-white/10 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search
                      className="w-3.5 h-3.5 text-[#64748b] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={movieSearch}
                      onChange={(e) => setMovieSearch(e.target.value)}
                      placeholder="Search movies by title, year, language, or actor..."
                      aria-label="Search movies to pin"
                      className="w-full rounded-lg bg-[#0e131f] border border-white/10 pl-8 pr-3 py-2 text-xs text-[#f8fafc] placeholder-[#64748b] focus:outline-none focus:border-[#14b8a6]"
                    />
                  </div>

                  <div className="inline-flex rounded-lg bg-[#0e131f] p-0.5 border border-white/10">
                    <button
                      type="button"
                      onClick={() => setPickerScope('matching')}
                      className={`px-3 py-1.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                        pickerScope === 'matching'
                          ? 'bg-[#14b8a6] text-[#0e131f]'
                          : 'text-[#94a3b8] hover:text-[#f8fafc]'
                      }`}
                    >
                      In Section ({selectedSection.ruleType === 'all-recent' ? moviesList.length : sectionMatchingIds.size})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickerScope('all')}
                      className={`px-3 py-1.5 rounded-md text-[11px] font-semibold cursor-pointer ${
                        pickerScope === 'all'
                          ? 'bg-[#14b8a6] text-[#0e131f]'
                          : 'text-[#94a3b8] hover:text-[#f8fafc]'
                      }`}
                    >
                      All Movies ({moviesList.length})
                    </button>
                  </div>
                </div>

                {filteredMovies.length === 0 ? (
                  <p className="text-xs text-[#94a3b8] text-center py-6">
                    No movies match your search filter.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-[420px] overflow-y-auto pr-1">
                    {filteredMovies.map((mov) => {
                      const rankIdx = draftIds.indexOf(mov.id);
                      const isPinned = rankIdx >= 0;
                      return (
                        <button
                          key={mov.id}
                          type="button"
                          onClick={() =>
                            setDraftIds((prev) =>
                              togglePinnedMovieId(prev, mov.id, MAX_PINNED_MOVIES)
                            )
                          }
                          className={`group text-left rounded-lg overflow-hidden border transition-all cursor-pointer ${
                            isPinned
                              ? 'border-[#f5b915] bg-[#f5b915]/10'
                              : 'border-white/10 bg-[#0e131f] hover:border-[#14b8a6]/60'
                          }`}
                        >
                          <div className="relative aspect-[2/3] bg-black overflow-hidden">
                            <img
                              src={sanitizeSafeImageSrc(
                                mov.posterUrl,
                                '/assets/logo-sm.jpg'
                              )}
                              alt=""
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                            {isPinned && (
                              <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#f5b915] text-[#0e131f] text-[10px] font-extrabold shadow">
                                #{rankIdx + 1}
                              </span>
                            )}
                            <span
                              className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shadow ${
                                isPinned
                                  ? 'bg-[#f5b915] text-[#0e131f]'
                                  : 'bg-black/70 text-white opacity-80 group-hover:opacity-100'
                              }`}
                            >
                              {isPinned ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Pin className="w-3 h-3" aria-hidden="true" />}
                            </span>
                          </div>
                          <div className="p-2">
                            <p className="text-[11px] font-semibold text-[#f8fafc] line-clamp-1">
                              {mov.title}
                            </p>
                            <p className="text-[10px] text-[#94a3b8] line-clamp-1">
                              {mov.releaseYear} · {mov.languageLabel || mov.quality}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
