import React, { useEffect, useState } from 'react';
import { Check, Edit3, Plus, Trash2, X } from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import {
  deleteCategoryFromCloud,
  deleteGenreFromCloud,
  isCloudOwnerConnected,
  syncCategoryToCloud,
  syncGenreToCloud,
} from '../../lib/catalogSync';
import { CategoryItem, GenreItem } from '../../types/admin';
import { AdminConfirmDialog } from './AdminConfirmDialog';

interface AdminTaxonomyManagerProps {
  mode: 'categories' | 'genres';
  canManage: boolean;
  onCatalogMutated: () => void;
}

export const AdminTaxonomyManager: React.FC<AdminTaxonomyManagerProps> = ({
  mode,
  canManage,
  onCatalogMutated,
}) => {
  const [items, setItems] = useState<Array<CategoryItem | GenreItem>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<CategoryItem | GenreItem | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const labelSingular = mode === 'categories' ? 'Category' : 'Genre';
  const labelPlural = mode === 'categories' ? 'Categories' : 'Genres';

  const loadItems = async () => {
    setLoading(true);
    setError(null);
    try {
      if (mode === 'categories') {
        const res = await adminApi.getCategories();
        setItems(res.categories);
      } else {
        const res = await adminApi.getGenres();
        setItems(res.genres);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to load ${labelPlural.toLowerCase()}.`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadItems();
    setEditingId(null);
  }, [mode]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !canManage) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === 'categories') {
        const res = await adminApi.createCategory({ name: newName.trim(), description: newDescription.trim() });
        if (isCloudOwnerConnected()) {
          const fresh = await adminApi.getCategories();
          const created = fresh.categories.find((c) => c.id === res.id);
          if (created) await syncCategoryToCloud(created);
        }
      } else {
        const res = await adminApi.createGenre({ name: newName.trim(), description: newDescription.trim() });
        if (isCloudOwnerConnected()) {
          const fresh = await adminApi.getGenres();
          const created = fresh.genres.find((g) => g.id === res.id);
          if (created) await syncGenreToCloud(created);
        }
      }
      setNewName('');
      setNewDescription('');
      await loadItems();
      onCatalogMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to add ${labelSingular.toLowerCase()}.`);
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (item: CategoryItem | GenreItem) => {
    setEditingId(item.id);
    setEditName(item.name);
    setEditDescription(item.description);
    setEditActive(Boolean(item.isActive));
  };

  const handleSaveEdit = async (id: string) => {
    if (!editName.trim() || !canManage) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === 'categories') {
        await adminApi.updateCategory(id, {
          name: editName.trim(),
          description: editDescription.trim(),
          isActive: editActive,
        });
        if (isCloudOwnerConnected()) {
          const fresh = await adminApi.getCategories();
          const updated = fresh.categories.find((c) => c.id === id);
          if (updated) await syncCategoryToCloud(updated);
        }
      } else {
        await adminApi.updateGenre(id, {
          name: editName.trim(),
          description: editDescription.trim(),
          isActive: editActive,
        });
        if (isCloudOwnerConnected()) {
          const fresh = await adminApi.getGenres();
          const updated = fresh.genres.find((g) => g.id === id);
          if (updated) await syncGenreToCloud(updated);
        }
      }
      setEditingId(null);
      await loadItems();
      onCatalogMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setDialogError(null);
    setError(null);
    try {
      if (mode === 'categories') {
        await adminApi.deleteCategory(deleteTarget.id);
        if (isCloudOwnerConnected()) {
          await deleteCategoryFromCloud(deleteTarget.id);
        }
      } else {
        await adminApi.deleteGenre(deleteTarget.id);
        if (isCloudOwnerConnected()) {
          await deleteGenreFromCloud(deleteTarget.id);
        }
      }
      setDeleteTarget(null);
      await loadItems();
      onCatalogMutated();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delete failed.';
      setDialogError(msg);
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div>
        <h2 className="font-display text-lg font-bold text-[#f8fafc]">{labelPlural}</h2>
        <p className="text-xs text-[#94a3b8]">
          Manage storefront taxonomy filters and navigation shelves.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}

      {canManage && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl bg-[#131a29] border border-white/10 p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
        >
          <div className="sm:col-span-2 space-y-1.5">
            <label htmlFor="tax-name" className="block text-xs font-semibold text-[#cbd5e1]">
              New {labelSingular} Name
            </label>
            <input
              id="tax-name"
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={mode === 'categories' ? 'e.g. Anime' : 'e.g. Cyberpunk'}
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2 space-y-1.5">
            <label htmlFor="tax-desc" className="block text-xs font-semibold text-[#cbd5e1]">
              Description (Optional)
            </label>
            <input
              id="tax-desc"
              type="text"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Short description"
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#14b8a6] hover:brightness-110 text-xs font-bold text-[#0e131f] cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add {labelSingular}</span>
          </button>
        </form>
      )}

      <div className="rounded-xl bg-[#131a29] border border-white/10 overflow-hidden">
        {loading ? (
          <div className="p-5 space-y-2.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-10 rounded bg-[#1b2436] animate-pulse" />
            ))}
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-[#94a3b8] bg-[#0e131f]/60">
                <th className="py-3 px-4">Name</th>
                <th className="py-3 px-4">Slug</th>
                <th className="py-3 px-4">Description</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {items.map((item) => {
                const isEditing = editingId === item.id;
                return (
                  <tr key={item.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-4 font-semibold text-[#f8fafc]">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          aria-label="Edit taxonomy name"
                          className="rounded bg-[#0e131f] border border-[#14b8a6] px-2.5 py-1 text-xs text-[#f8fafc] focus:outline-none"
                        />
                      ) : (
                        item.name
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-[#94a3b8] font-mono text-[11px]">
                      {item.slug}
                    </td>
                    <td className="py-2.5 px-4 text-[#94a3b8]">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editDescription}
                          onChange={(e) => setEditDescription(e.target.value)}
                          aria-label="Edit taxonomy description"
                          className="w-full rounded bg-[#0e131f] border border-white/20 px-2.5 py-1 text-xs text-[#f8fafc] focus:outline-none"
                        />
                      ) : (
                        item.description || '—'
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      {isEditing ? (
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editActive}
                            onChange={(e) => setEditActive(e.target.checked)}
                            className="accent-[#14b8a6]"
                          />
                          <span>Active</span>
                        </label>
                      ) : (
                        <span className={item.isActive ? 'text-[#16a34a] font-semibold' : 'text-[#64748b]'}>
                          {item.isActive ? 'Active' : 'Hidden'}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {canManage ? (
                        isEditing ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(item.id)}
                              aria-label="Save changes"
                              className="p-1.5 rounded bg-[#14b8a6] text-[#0e131f] cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              aria-label="Cancel edit"
                              className="p-1.5 rounded bg-[#1b2436] text-[#94a3b8] cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEdit(item)}
                              aria-label={`Edit ${item.name}`}
                              className="p-1.5 rounded bg-[#1b2436] hover:bg-[#233048] text-[#cbd5e1] cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDialogError(null);
                                setDeleteTarget(item);
                              }}
                              aria-label={`Delete ${item.name}`}
                              className="p-1.5 rounded bg-[#1b2436] hover:bg-red-600/20 text-[#94a3b8] hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        )
                      ) : (
                        <span className="text-[11px] text-[#64748b]">Read-only</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete ${labelSingular}`}
        description={
          deleteTarget
            ? `Remove "${deleteTarget.name}" from the ${labelPlural.toLowerCase()} list?`
            : ''
        }
        confirmLabel="Delete"
        busy={busy}
        error={dialogError}
        onConfirm={handleDelete}
        onCancel={() => {
          setDeleteTarget(null);
          setDialogError(null);
        }}
      />
    </div>
  );
};
