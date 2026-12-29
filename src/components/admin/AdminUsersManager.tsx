import React, { useEffect, useState } from 'react';
import { Ban, CheckCircle2, Eye, Search, Trash2, Users, X } from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import { AdminUserItem, UserHistoryEntry } from '../../types/admin';
import { formatWatchHours, sanitizeSafeImageSrc } from '../../utils/adminLogic';
import { AdminConfirmDialog } from './AdminConfirmDialog';

interface AdminUsersManagerProps {
  canModerateUsers: boolean;
}

export const AdminUsersManager: React.FC<AdminUsersManagerProps> = ({
  canModerateUsers,
}) => {
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [selectedUser, setSelectedUser] = useState<AdminUserItem | null>(null);
  const [userHistory, setUserHistory] = useState<UserHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminUserItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const loadUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getUsers({ search, status: statusFilter });
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch users.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, [search, statusFilter]);

  const handleToggleBlock = async (user: AdminUserItem) => {
    if (!canModerateUsers) return;
    const nextStatus = user.status === 'active' ? 'blocked' : 'active';
    setBusyId(user.id);
    setError(null);
    try {
      await adminApi.updateUserStatus(user.id, nextStatus);
      await loadUsers();
      if (selectedUser?.id === user.id) {
        setSelectedUser({ ...selectedUser, status: nextStatus });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user status.');
    } finally {
      setBusyId(null);
    }
  };

  const openUserHistory = async (user: AdminUserItem) => {
    setSelectedUser(user);
    setHistoryLoading(true);
    setUserHistory([]);
    try {
      const res = await adminApi.getUserHistory(user.id);
      setUserHistory(res.history);
    } catch {
      setUserHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setDialogError(null);
    setError(null);
    try {
      await adminApi.deleteUser(deleteTarget.id);
      if (selectedUser?.id === deleteTarget.id) {
        setSelectedUser(null);
      }
      setDeleteTarget(null);
      await loadUsers();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete user.';
      setDialogError(msg);
      setError(msg);
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-lg font-bold text-[#f8fafc]">Users Management</h2>
        <p className="text-xs text-[#94a3b8]">
          Inspect viewer accounts, review streaming activity, and block or restore account access.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Search & Status Filter */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#64748b] absolute left-3 top-2.5" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search users"
            placeholder="Search by name, email, or country..."
            className="w-full rounded-lg bg-[#131a29] border border-white/10 focus:border-[#14b8a6] pl-9 pr-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter users by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg bg-[#131a29] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
        >
          <option value="">All Accounts</option>
          <option value="active">Active</option>
          <option value="blocked">Blocked</option>
        </select>
      </div>

      {/* Users Table */}
      <div className="rounded-xl bg-[#131a29] border border-white/10 overflow-hidden">
        {loading ? (
          <div className="p-5 space-y-2.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-11 rounded bg-[#1b2436] animate-pulse" />
            ))}
          </div>
        ) : users.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Users className="w-8 h-8 text-[#64748b] mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#f8fafc]">No users found</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-[#94a3b8] bg-[#0e131f]/60">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Country & Device</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Streams</th>
                  <th className="py-3 px-4 text-right">Watch Time</th>
                  <th className="py-3 px-4">Registered</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {users.map((user) => (
                  <tr key={user.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <span
                          style={{ backgroundColor: user.avatarColor || '#14b8a6' }}
                          className="w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold text-[#0e131f] shrink-0"
                        >
                          {user.name.slice(0, 1).toUpperCase()}
                        </span>
                        <div>
                          <p className="font-semibold text-[#f8fafc]">
                            {user.name}{' '}
                            <span className="text-[10px] font-normal text-[#64748b]">
                              {user.isDemo ? '(Demo)' : '(Live)'}
                            </span>
                          </p>
                          <p className="text-[11px] text-[#94a3b8]">{user.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-[#cbd5e1]">
                      {user.country} · {user.deviceType}
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`font-semibold ${
                          user.status === 'active' ? 'text-[#16a34a]' : 'text-red-400'
                        }`}
                      >
                        {user.status === 'active' ? 'Active' : 'Blocked'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right text-[#cbd5e1] tabular-nums">
                      {user.watchCount}
                    </td>
                    <td className="py-2.5 px-4 text-right text-[#cbd5e1] tabular-nums">
                      {formatWatchHours(user.totalWatchMinutes)}
                    </td>
                    <td className="py-2.5 px-4 text-[#94a3b8] tabular-nums">
                      {user.registeredAt.slice(0, 10)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openUserHistory(user)}
                          aria-label={`View watch history for ${user.name}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1b2436] hover:bg-[#233048] text-[11px] font-semibold text-[#cbd5e1] cursor-pointer"
                        >
                          <Eye className="w-3 h-3 text-[#14b8a6]" aria-hidden="true" />
                          <span>Details</span>
                        </button>
                        {canModerateUsers && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === user.id}
                              onClick={() => handleToggleBlock(user)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                                user.status === 'active'
                                  ? 'bg-red-500/15 hover:bg-red-500/25 text-red-300'
                                  : 'bg-[#16a34a]/15 hover:bg-[#16a34a]/25 text-[#86efac]'
                              }`}
                            >
                              {user.status === 'active' ? (
                                <>
                                  <Ban className="w-3 h-3" aria-hidden="true" />
                                  <span>Block</span>
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                  <span>Unblock</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDialogError(null);
                                setDeleteTarget(user);
                              }}
                              aria-label={`Delete user ${user.name}`}
                              className="p-1.5 rounded bg-[#1b2436] hover:bg-red-600/20 text-[#94a3b8] hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* User Details & Watch History Modal */}
      {selectedUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-details-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-xl rounded-xl bg-[#131a29] border border-white/10 p-6 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="user-details-title" className="font-display text-base font-bold text-[#f8fafc]">
                  {selectedUser.name}
                </h3>
                <p className="text-xs text-[#94a3b8]">
                  {selectedUser.email} · {selectedUser.country} · Registered {selectedUser.registeredAt.slice(0, 10)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                aria-label="Close user details"
                className="p-1.5 rounded-lg text-[#94a3b8] hover:text-[#f8fafc] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center justify-between rounded-lg bg-[#0e131f] border border-white/10 px-4 py-2.5 text-xs">
              <span>
                Status:{' '}
                <strong className={selectedUser.status === 'active' ? 'text-[#16a34a]' : 'text-red-400'}>
                  {selectedUser.status === 'active' ? 'Active' : 'Blocked'}
                </strong>
              </span>
              {canModerateUsers && (
                <button
                  type="button"
                  onClick={() => handleToggleBlock(selectedUser)}
                  className="font-semibold text-[#14b8a6] hover:underline cursor-pointer"
                >
                  {selectedUser.status === 'active' ? 'Block Account' : 'Unblock Account'}
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#94a3b8]">
                User Watch History
              </h4>
              {historyLoading ? (
                <div className="h-24 rounded-lg bg-[#1b2436] animate-pulse" />
              ) : userHistory.length === 0 ? (
                <p className="text-xs text-[#94a3b8] py-4">No watch sessions logged for this user.</p>
              ) : (
                <div className="divide-y divide-white/5 rounded-lg bg-[#0e131f] border border-white/10">
                  {userHistory.map((item) => {
                    const safePoster = sanitizeSafeImageSrc(item.posterUrl);
                    return (
                      <div key={item.id} className="p-3 flex items-center gap-3 text-xs">
                        {safePoster ? (
                          <img
                            src={safePoster}
                            alt=""
                            className="w-8 h-11 rounded object-cover bg-[#131a29] shrink-0"
                          />
                        ) : (
                          <div className="w-8 h-11 rounded bg-[#131a29] border border-white/10 shrink-0" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-[#f8fafc] truncate">{item.movieTitle}</p>
                          <p className="text-[11px] text-[#94a3b8] tabular-nums">
                            {item.durationMinutes}m · {item.progressPercent}% complete · {item.deviceType}
                          </p>
                        </div>
                        <span className="text-[11px] text-[#64748b] tabular-nums shrink-0">
                          {item.watchedAt.slice(0, 10)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete User"
        description={
          deleteTarget
            ? `Permanently delete "${deleteTarget.name}" (${deleteTarget.email}) and their watch history? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete User"
        busy={deleteBusy}
        error={dialogError}
        onConfirm={handleDeleteConfirmed}
        onCancel={() => {
          setDeleteTarget(null);
          setDialogError(null);
        }}
      />
    </div>
  );
};
