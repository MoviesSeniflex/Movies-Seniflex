import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  LayoutList,
  Pencil,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import {
  deleteSectionFromCloud,
  syncSectionToCloud,
  waitForCloudOwnerConnection,
} from '../../lib/catalogSync';
import { AdminHomepageSection, CategoryItem, GenreItem } from '../../types/admin';
import { HOMEPAGE_SECTIONS_BEFORE_ACTORS_LIMIT } from '../../utils/catalogLogic';

interface AdminHomepageSectionsManagerProps {
  onCatalogMutated: () => void;
}

const EMPTY_FORM: Omit<AdminHomepageSection, 'id' | 'createdAt' | 'updatedAt'> = {
  title: '',
  subtitle: '',
  ruleType: 'category',
  ruleValue: '',
  movieIds: [],
  sortOrder: 10,
  isActive: true,
};

export const AdminHomepageSectionsManager: React.FC<AdminHomepageSectionsManagerProps> = ({
  onCatalogMutated,
}) => {
  const [sections, setSections] = useState<AdminHomepageSection[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [genres, setGenres] = useState<GenreItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [secRes, catRes, genRes] = await Promise.all([
        adminApi.getSections(),
        adminApi.getCategories(),
        adminApi.getGenres(),
      ]);
      const loadedSections = secRes.sections || [];
      setSections(loadedSections);
      setCategories(catRes.categories || []);
      setGenres(genRes.genres || []);
      setForm((prev) =>
        editingId ? prev : { ...prev, sortOrder: loadedSections.length + 1 }
      );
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
    setTimeout(() => setFeedback(null), 2600);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      setError('Section title is required.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      let targetId = editingId || '';
      if (editingId) {
        await adminApi.updateSection(editingId, form);
        flash('Homepage section updated.');
      } else {
        const created = await adminApi.createSection(form);
        targetId = created.id || '';
        flash('Homepage section created.');
      }
      if (await waitForCloudOwnerConnection()) {
        const fresh = await adminApi.getSections();
        const target =
          fresh.sections.find((s) => s.id === targetId) ||
          fresh.sections.find((s) => s.title === form.title);
        if (target) {
          await syncSectionToCloud(target);
        }
      }
      setEditingId(null);
      setForm({ ...EMPTY_FORM, sortOrder: sections.length + 1 });
      await loadAll();
      onCatalogMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save section.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (sec: AdminHomepageSection) => {
    try {
      await adminApi.updateSection(sec.id, { isActive: !sec.isActive });
      if (await waitForCloudOwnerConnection()) {
        await syncSectionToCloud({ ...sec, isActive: !sec.isActive });
      }
      await loadAll();
      onCatalogMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle section.');
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const swapIdx = index + direction;
    if (swapIdx < 0 || swapIdx >= sections.length) return;
    const reordered = [...sections];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(swapIdx, 0, moved);
    const updates = reordered
      .map((sec, idx) => ({ sec, nextOrder: idx + 1 }))
      .filter(({ sec, nextOrder }) => sec.sortOrder !== nextOrder);
    if (updates.length === 0) return;
    try {
      await Promise.all(
        updates.map(({ sec, nextOrder }) =>
          adminApi.updateSection(sec.id, { sortOrder: nextOrder })
        )
      );
      if (await waitForCloudOwnerConnection()) {
        await Promise.all(
          updates.map(({ sec, nextOrder }) =>
            syncSectionToCloud({ ...sec, sortOrder: nextOrder })
          )
        );
      }
      await loadAll();
      onCatalogMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reorder sections.');
    }
  };

  const handleDelete = async (sec: AdminHomepageSection) => {
    try {
      await adminApi.deleteSection(sec.id);
      if (await waitForCloudOwnerConnection()) {
        await deleteSectionFromCloud(sec.id);
      }
      flash(`Deleted "${sec.title}".`);
      await loadAll();
      onCatalogMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete section.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#f8fafc] flex items-center gap-2">
            <LayoutList className="w-5 h-5 text-[#14b8a6]" />
            <span>Homepage Sections Manager</span>
          </h2>
          <p className="text-xs text-[#94a3b8] mt-0.5">
            First {HOMEPAGE_SECTIONS_BEFORE_ACTORS_LIMIT} visible sections appear above the actor rows. All additional sections (6th+) automatically appear below Movies by bollywood actors &amp; Movies by south actors.
          </p>
        </div>
        {feedback && (
          <span className="text-xs font-semibold text-[#14b8a6] bg-[#14b8a6]/10 border border-[#14b8a6]/30 px-3 py-1.5 rounded-lg">
            {feedback}
          </span>
        )}
      </div>

      {error && (
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Create / Edit Form */}
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-bold text-[#f8fafc]">
            {editingId ? 'Edit Homepage Section' : 'Add New Homepage Section'}
          </h3>
          {editingId && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setForm({ ...EMPTY_FORM, sortOrder: sections.length + 1 });
              }}
              className="inline-flex items-center gap-1 text-xs text-[#94a3b8] hover:text-[#f8fafc] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="space-y-1">
            <label htmlFor="sec-title" className="text-xs font-semibold text-[#cbd5e1]">
              Section Heading *
            </label>
            <input
              id="sec-title"
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
              placeholder="e.g. Bengali Hits 2026"
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="sec-subtitle" className="text-xs font-semibold text-[#cbd5e1]">
              Subtitle (Optional)
            </label>
            <input
              id="sec-subtitle"
              type="text"
              value={form.subtitle}
              onChange={(e) => setForm((p) => ({ ...p, subtitle: e.target.value }))}
              placeholder="Short description under title"
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="sec-rule" className="text-xs font-semibold text-[#cbd5e1]">
              Filter Source
            </label>
            <select
              id="sec-rule"
              value={form.ruleType}
              onChange={(e) => {
                const nextRule = e.target.value as AdminHomepageSection['ruleType'];
                setForm((p) => ({
                  ...p,
                  ruleType: nextRule,
                  ruleValue:
                    nextRule === 'all-recent' || nextRule === 'download-only' || nextRule === 'manual'
                      ? ''
                      : p.ruleValue,
                }));
              }}
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
            >
              <option value="category">By Category</option>
              <option value="genre">By Genre</option>
              <option value="section">By Section Tag</option>
              <option value="download-only">Download-Only Movies</option>
              <option value="manual">Manual Movie Selection</option>
              <option value="all-recent">All Recent Movies</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="sec-val" className="text-xs font-semibold text-[#cbd5e1]">
              Value / Tag
            </label>
            {form.ruleType === 'category' ? (
              <select
                id="sec-val"
                value={form.ruleValue}
                onChange={(e) => setForm((p) => ({ ...p, ruleValue: e.target.value }))}
                className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
              >
                <option value="">Select category…</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>{c.name}</option>
                ))}
              </select>
            ) : form.ruleType === 'genre' ? (
              <select
                id="sec-val"
                value={form.ruleValue}
                onChange={(e) => setForm((p) => ({ ...p, ruleValue: e.target.value }))}
                className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
              >
                <option value="">Select genre…</option>
                {genres.map((g) => (
                  <option key={g.id} value={g.name}>{g.name}</option>
                ))}
              </select>
            ) : (
              <input
                id="sec-val"
                type="text"
                disabled={
                  form.ruleType === 'all-recent' ||
                  form.ruleType === 'download-only' ||
                  form.ruleType === 'manual'
                }
                value={form.ruleValue}
                onChange={(e) => setForm((p) => ({ ...p, ruleValue: e.target.value }))}
                placeholder={
                  form.ruleType === 'all-recent'
                    ? 'Automatic (all recent)'
                    : form.ruleType === 'download-only'
                    ? 'Automatic (download-only)'
                    : form.ruleType === 'manual'
                    ? 'Use HOME SHOW FIRST to pick movies'
                    : 'recently-added, trending…'
                }
                className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none disabled:opacity-50"
              />
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-4">
            <label className="inline-flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm((p) => ({ ...p, isActive: e.target.checked }))}
                className="accent-[#14b8a6]"
              />
              Visible on homepage
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-[#cbd5e1]">
              <span>Order:</span>
              <input
                type="number"
                min={0}
                max={9999}
                value={form.sortOrder}
                onChange={(e) => setForm((p) => ({ ...p, sortOrder: Number(e.target.value) || 0 }))}
                className="w-16 rounded-md bg-[#0e131f] border border-white/10 px-2 py-1 text-xs text-[#f8fafc] tabular-nums"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#14b8a6] hover:brightness-110 text-[#0e131f] font-bold text-xs cursor-pointer disabled:opacity-50"
          >
            {editingId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{saving ? 'Saving…' : editingId ? 'Save Changes' : 'Add Section'}</span>
          </button>
        </div>
      </form>

      {/* Sections List */}
      <div className="rounded-xl bg-[#131a29] border border-white/10 overflow-hidden">
        {loading ? (
          <div className="py-12 flex justify-center">
            <div className="w-6 h-6 rounded-full border-2 border-[#14b8a6] border-t-transparent animate-spin" />
          </div>
        ) : sections.length === 0 ? (
          <p className="py-10 text-center text-xs text-[#94a3b8]">
            No homepage sections configured yet. Create one above!
          </p>
        ) : (
          <div className="divide-y divide-white/5">
            {(() => {
              let visibleRank = 0;
              return sections.map((sec, idx) => {
                const currentVisibleRank = sec.isActive ? ++visibleRank : null;
                const isBelowActors =
                  currentVisibleRank !== null &&
                  currentVisibleRank > HOMEPAGE_SECTIONS_BEFORE_ACTORS_LIMIT;
                const showActorsDividerBefore =
                  currentVisibleRank === HOMEPAGE_SECTIONS_BEFORE_ACTORS_LIMIT + 1;
                const pinnedCount = Array.isArray(sec.movieIds) ? sec.movieIds.length : 0;
                return (
                  <React.Fragment key={sec.id}>
                    {showActorsDividerBefore && (
                      <div className="px-4 py-2 bg-[#0e131f]/80 border-y border-[#14b8a6]/25 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold tracking-wide text-[#5eead4]">
                          Movies by bollywood actors &amp; Movies by south actors
                        </span>
                        <span className="text-[10px] font-semibold text-[#94a3b8] uppercase tracking-wider shrink-0">
                          Sections below appear underneath
                        </span>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.02]">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-mono text-[#64748b] tabular-nums">#{sec.sortOrder}</span>
                          <p className="text-sm font-bold text-[#f8fafc] truncate">{sec.title}</p>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              sec.isActive ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-[#94a3b8]'
                            }`}
                          >
                            {sec.isActive ? 'Visible' : 'Hidden'}
                          </span>
                          {currentVisibleRank !== null && (
                            <span
                              className={`text-[10px] font-semibold ${
                                isBelowActors ? 'text-[#f5b915]' : 'text-[#14b8a6]'
                              }`}
                            >
                              {isBelowActors ? 'Below Actors' : 'Above Actors'}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#94a3b8] mt-0.5 truncate">
                          {sec.subtitle || 'No subtitle'} · Rule: <span className="text-[#f5b915]">{sec.ruleType}</span>
                          {sec.ruleValue ? ` (${sec.ruleValue})` : ''}
                          {pinnedCount > 0 && (
                            <span className="text-[#5eead4] font-semibold">
                              {' '}· {pinnedCount} shown first
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMove(idx, -1)}
                          aria-label={`Move ${sec.title} up`}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[#cbd5e1] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === sections.length - 1}
                          onClick={() => handleMove(idx, 1)}
                          aria-label={`Move ${sec.title} down`}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[#cbd5e1] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(sec)}
                          aria-label={sec.isActive ? `Hide ${sec.title}` : `Show ${sec.title}`}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[#cbd5e1] cursor-pointer"
                        >
                          {sec.isActive ? <Eye className="w-3.5 h-3.5 text-[#14b8a6]" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(sec.id);
                            setForm({
                              title: sec.title,
                              subtitle: sec.subtitle || '',
                              ruleType: sec.ruleType,
                              ruleValue: sec.ruleValue || '',
                              movieIds: sec.movieIds || [],
                              sortOrder: sec.sortOrder,
                              isActive: sec.isActive,
                            });
                            formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }}
                          aria-label={`Edit ${sec.title}`}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[#f5b915] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(sec)}
                          aria-label={`Delete ${sec.title}`}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </React.Fragment>
                );
              });
            })()}
          </div>
        )}
      </div>
    </div>
  );
};

