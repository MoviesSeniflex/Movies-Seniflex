import React, { useEffect, useState } from 'react';
import { Shield, Trash2, UserPlus } from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import {
  ActivityLogItem,
  AdminAccountItem,
  AdminRole,
  AdminSessionUser,
} from '../../types/admin';
import { AdminConfirmDialog } from './AdminConfirmDialog';

interface AdminSecurityViewProps {
  currentAdmin: AdminSessionUser;
  canManageAdmins: boolean;
}

export const AdminSecurityView: React.FC<AdminSecurityViewProps> = ({
  currentAdmin,
  canManageAdmins,
}) => {
  const [admins, setAdmins] = useState<AdminAccountItem[]>([]);
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<AdminRole>('content_manager');
  const [creating, setCreating] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AdminAccountItem | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [adminsRes, logsRes] = await Promise.all([
        adminApi.getAdmins(),
        adminApi.getActivityLogs(),
      ]);
      setAdmins(adminsRes.admins);
      setLogs(logsRes.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin team data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageAdmins) return;
    setError(null);
    setCreating(true);
    try {
      await adminApi.createAdmin({
        name: newName.trim(),
        email: newEmail.trim(),
        password: newPassword,
        role: newRole,
      });
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create admin account.');
    } finally {
      setCreating(false);
    }
  };

  const handleRoleChange = async (account: AdminAccountItem, role: AdminRole) => {
    if (!canManageAdmins) return;
    setError(null);
    try {
      await adminApi.updateAdmin(account.id, { role });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  const handleToggleActive = async (account: AdminAccountItem) => {
    if (!canManageAdmins) return;
    setError(null);
    try {
      await adminApi.updateAdmin(account.id, {
        status: account.status === 'active' ? 'disabled' : 'active',
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!deleteTarget) return;
    setError(null);
    try {
      await adminApi.deleteAdmin(deleteTarget.id);
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-lg font-bold text-[#f8fafc]">
          Admin Management & Activity Audit
        </h2>
        <p className="text-xs text-[#94a3b8]">
          Server-enforced Role-Based Access Control (Super Admin, Content Manager, Moderator) and full security audit trail.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Role Matrix Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl bg-[#131a29] border border-white/10 p-4 space-y-1">
          <p className="text-xs font-bold text-[#f5b915]">Super Admin</p>
          <p className="text-[11px] text-[#94a3b8]">
            Full catalog, stream probing, user moderation, team RBAC management, and site settings.
          </p>
        </div>
        <div className="rounded-xl bg-[#131a29] border border-white/10 p-4 space-y-1">
          <p className="text-xs font-bold text-[#14b8a6]">Content Manager</p>
          <p className="text-[11px] text-[#94a3b8]">
            Create/edit/publish movies, manage categories & genres, and replace video streams.
          </p>
        </div>
        <div className="rounded-xl bg-[#131a29] border border-white/10 p-4 space-y-1">
          <p className="text-xs font-bold text-[#cbd5e1]">Moderator</p>
          <p className="text-[11px] text-[#94a3b8]">
            Moderate reviews & comments, resolve playback reports, and block abusive accounts.
          </p>
        </div>
      </div>

      {/* Owner-Only Protection Notice */}
      <div className="rounded-xl bg-[#14b8a6]/10 border border-[#14b8a6]/30 p-4 flex items-center gap-3 text-xs text-[#cbd5e1]">
        <Shield className="w-4 h-4 text-[#14b8a6] shrink-0" aria-hidden="true" />
        <span>
          <strong className="text-[#f8fafc]">Owner-Only Lock Active:</strong> Only the authorized site owner account (<span className="text-[#14b8a6] font-semibold">{currentAdmin.email}</span>) can sign in and view the Admin Panel. Public visitors cannot see or access any admin routes, and adding other admin users is disabled.
        </span>
      </div>

      {/* Add Admin Form (Super Admin only) */}
      {canManageAdmins ? (
        <form
          onSubmit={handleCreateAdmin}
          className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4 opacity-70"
        >
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#14b8a6]" aria-hidden="true" />
            <h3 className="font-display text-sm font-bold text-[#f8fafc]">Add Administrator (Disabled in Owner-Only Mode)</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div className="space-y-1">
              <label htmlFor="adm-new-name" className="block text-xs font-semibold text-[#cbd5e1]">
                Name
              </label>
              <input
                id="adm-new-name"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Jane Doe"
                className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="adm-new-email" className="block text-xs font-semibold text-[#cbd5e1]">
                Email
              </label>
              <input
                id="adm-new-email"
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="editor@moviesseniflex.com"
                className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="adm-new-pass" className="block text-xs font-semibold text-[#cbd5e1]">
                Password
              </label>
              <input
                id="adm-new-pass"
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="adm-new-role" className="block text-xs font-semibold text-[#cbd5e1]">
                Role
              </label>
              <select
                id="adm-new-role"
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as AdminRole)}
                className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
              >
                <option value="content_manager">Content Manager</option>
                <option value="moderator">Moderator</option>
                <option value="super_admin">Super Admin</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="px-4 py-2 rounded-lg bg-[#14b8a6] hover:brightness-110 text-[#0e131f] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {creating ? 'Creating...' : 'Create Admin'}
            </button>
          </div>
        </form>
      ) : (
        <div className="rounded-xl bg-[#131a29] border border-white/10 p-4 flex items-center gap-3 text-xs text-[#94a3b8]">
          <Shield className="w-4 h-4 text-[#f5b915] shrink-0" aria-hidden="true" />
          <span>Only Super Admins can invite, modify, or remove administrator accounts.</span>
        </div>
      )}

      {/* Team Table */}
      <div className="rounded-xl bg-[#131a29] border border-white/10 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10">
          <h3 className="font-display text-sm font-bold text-[#f8fafc]">Administrator Accounts</h3>
        </div>
        {loading ? (
          <div className="p-5 h-24 animate-pulse" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-[#94a3b8] bg-[#0e131f]/60">
                  <th className="py-3 px-4">Administrator</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Last Login</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {admins.map((adm) => {
                  const isSelf = adm.id === currentAdmin.id;
                  return (
                    <tr key={adm.id} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 px-4">
                        <p className="font-semibold text-[#f8fafc]">
                          {adm.name} {isSelf ? '(You)' : ''}
                        </p>
                        <p className="text-[11px] text-[#94a3b8]">{adm.email}</p>
                      </td>
                      <td className="py-2.5 px-4">
                        {canManageAdmins && !isSelf ? (
                          <select
                            aria-label={`Role for ${adm.name}`}
                            value={adm.role}
                            onChange={(e) => handleRoleChange(adm, e.target.value as AdminRole)}
                            className="rounded bg-[#0e131f] border border-white/10 px-2.5 py-1 text-xs text-[#f8fafc]"
                          >
                            <option value="super_admin">Super Admin</option>
                            <option value="content_manager">Content Manager</option>
                            <option value="moderator">Moderator</option>
                          </select>
                        ) : (
                          <span className="font-semibold text-[#14b8a6]">
                            {adm.role.replace('_', ' ')}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className={adm.status === 'active' ? 'text-[#16a34a] font-semibold' : 'text-red-400 font-semibold'}>
                          {adm.status === 'active' ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-[#94a3b8] tabular-nums">
                        {adm.lastLoginAt ? adm.lastLoginAt.slice(0, 16).replace('T', ' ') : 'Never'}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {canManageAdmins && !isSelf ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleActive(adm)}
                              className="px-2.5 py-1 rounded bg-[#1b2436] hover:bg-[#233048] text-[11px] font-semibold text-[#cbd5e1] cursor-pointer"
                            >
                              {adm.status === 'active' ? 'Disable' : 'Enable'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(adm)}
                              aria-label={`Remove admin ${adm.name}`}
                              className="p-1.5 rounded bg-[#1b2436] hover:bg-red-600/20 text-[#94a3b8] hover:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#64748b]">Protected</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Activity Logs Table */}
      <div className="rounded-xl bg-[#131a29] border border-white/10 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10">
          <h3 className="font-display text-sm font-bold text-[#f8fafc]">Activity Audit Log</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-[#94a3b8] bg-[#0e131f]/60">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 px-4 text-[#94a3b8] tabular-nums whitespace-nowrap">
                    {log.createdAt.slice(0, 19).replace('T', ' ')}
                  </td>
                  <td className="py-2.5 px-4 text-[#cbd5e1] whitespace-nowrap">
                    {log.actorName} ({log.actorRole.replace('_', ' ')})
                  </td>
                  <td className="py-2.5 px-4 font-semibold text-[#f8fafc]">{log.action}</td>
                  <td className="py-2.5 px-4 text-[#94a3b8]">{log.details || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Administrator"
        description={
          deleteTarget
            ? `Permanently revoke Admin Panel access for ${deleteTarget.name} (${deleteTarget.email})?`
            : ''
        }
        confirmLabel="Remove Admin"
        onConfirm={handleDeleteConfirmed}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
