import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  CheckCheck,
  EyeOff,
  Flag,
  History,
  Mail,
  MessageSquare,
  RotateCcw,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import {
  NotificationItem,
  ReportItem,
  ReviewItem,
  WatchHistoryLogItem,
} from '../../types/admin';
import { sanitizeSafeImageSrc } from '../../utils/adminLogic';
import { AdminConfirmDialog } from './AdminConfirmDialog';

interface AdminEngagementViewsProps {
  section: 'comments' | 'watch-history' | 'reports' | 'notifications';
  canModerate: boolean;
  onNotificationsChanged?: () => void;
  onReportsChanged?: () => void;
}

export const AdminEngagementViews: React.FC<AdminEngagementViewsProps> = ({
  section,
  canModerate,
  onNotificationsChanged,
  onReportsChanged,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [comments, setComments] = useState<ReviewItem[]>([]);
  const [commentFilter, setCommentFilter] = useState('');
  const [deleteCommentTarget, setDeleteCommentTarget] = useState<ReviewItem | null>(null);
  const [commentBusy, setCommentBusy] = useState(false);
  const [commentDialogError, setCommentDialogError] = useState<string | null>(null);

  const [history, setHistory] = useState<WatchHistoryLogItem[]>([]);
  const [deleteHistoryTarget, setDeleteHistoryTarget] = useState<WatchHistoryLogItem | null>(null);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyDialogError, setHistoryDialogError] = useState<string | null>(null);

  const [reports, setReports] = useState<ReportItem[]>([]);
  const [reportFilter, setReportFilter] = useState('');
  const [reportSearch, setReportSearch] = useState('');
  const [deleteReportTarget, setDeleteReportTarget] = useState<ReportItem | null>(null);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportDialogError, setReportDialogError] = useState<string | null>(null);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [deletingNotificationId, setDeletingNotificationId] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      if (section === 'comments') {
        const res = await adminApi.getComments(commentFilter || undefined);
        setComments(res.comments);
      } else if (section === 'watch-history') {
        const res = await adminApi.getWatchHistory();
        setHistory(res.history);
      } else if (section === 'reports') {
        const res = await adminApi.getReports(reportFilter || undefined, reportSearch || undefined);
        setReports(res.reports);
      } else if (section === 'notifications') {
        const res = await adminApi.getNotifications();
        setNotifications(res.notifications);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [section, commentFilter, reportFilter, reportSearch]);

  if (section === 'comments') {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#f8fafc]">Comments & Reviews</h2>
            <p className="text-xs text-[#94a3b8]">
              Approve viewer reviews, hide spam comments, or remove inappropriate entries.
            </p>
          </div>
          <select
            aria-label="Filter reviews by status"
            value={commentFilter}
            onChange={(e) => setCommentFilter(e.target.value)}
            className="rounded-lg bg-[#131a29] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
          >
            <option value="">All Reviews</option>
            <option value="pending">Pending Moderation</option>
            <option value="approved">Approved</option>
            <option value="hidden">Hidden</option>
          </select>
        </div>

        {error && (
          <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-300">
            {error}
          </div>
        )}

        <div className="rounded-xl bg-[#131a29] border border-white/10 divide-y divide-white/5">
          {loading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-14 rounded bg-[#1b2436] animate-pulse" />
              ))}
            </div>
          ) : comments.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <MessageSquare className="w-8 h-8 text-[#64748b] mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#f8fafc]">No reviews found</p>
            </div>
          ) : (
            comments.map((item) => (
              <div key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-[#f8fafc]">{item.authorName}</span>
                    <span className="text-[#64748b]">on</span>
                    <span className="font-semibold text-[#14b8a6]">{item.movieTitle}</span>
                    <span className="inline-flex items-center gap-0.5 text-[#f5b915] font-semibold tabular-nums">
                      <Star className="w-3 h-3 fill-[#f5b915]" aria-hidden="true" />
                      {item.rating}/5
                    </span>
                    <span className="text-[11px] text-[#64748b]">
                      {item.isDemo ? 'Demo' : 'Live'} · {item.status}
                    </span>
                  </div>
                  <p className="text-xs text-[#cbd5e1] leading-relaxed">{item.comment}</p>
                </div>

                {canModerate && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.status !== 'approved' && (
                      <button
                        type="button"
                        onClick={async () => {
                          setError(null);
                          try {
                            await adminApi.updateCommentStatus(item.id, 'approved');
                            await loadData();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Unable to approve review.');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#16a34a]/15 hover:bg-[#16a34a]/25 text-[11px] font-semibold text-[#86efac] cursor-pointer"
                      >
                        <Check className="w-3 h-3" aria-hidden="true" />
                        <span>Approve</span>
                      </button>
                    )}
                    {item.status !== 'hidden' && (
                      <button
                        type="button"
                        onClick={async () => {
                          setError(null);
                          try {
                            await adminApi.updateCommentStatus(item.id, 'hidden');
                            await loadData();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Unable to hide review.');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#1b2436] hover:bg-[#233048] text-[11px] font-semibold text-[#cbd5e1] cursor-pointer"
                      >
                        <EyeOff className="w-3 h-3" aria-hidden="true" />
                        <span>Hide</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setCommentDialogError(null);
                        setDeleteCommentTarget(item);
                      }}
                      aria-label={`Delete review by ${item.authorName}`}
                      className="p-1.5 rounded bg-[#1b2436] hover:bg-red-600/20 text-[#94a3b8] hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <AdminConfirmDialog
          open={Boolean(deleteCommentTarget)}
          title="Delete Review"
          description={
            deleteCommentTarget
              ? `Permanently delete review by ${deleteCommentTarget.authorName} on "${deleteCommentTarget.movieTitle}"?`
              : ''
          }
          confirmLabel="Delete Review"
          busy={commentBusy}
          error={commentDialogError}
          onConfirm={async () => {
            if (!deleteCommentTarget) return;
            setCommentBusy(true);
            setCommentDialogError(null);
            setError(null);
            try {
              await adminApi.deleteComment(deleteCommentTarget.id);
              setDeleteCommentTarget(null);
              await loadData();
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Unable to delete review.';
              setCommentDialogError(msg);
              setError(msg);
            } finally {
              setCommentBusy(false);
            }
          }}
          onCancel={() => {
            setDeleteCommentTarget(null);
            setCommentDialogError(null);
          }}
        />
      </div>
    );
  }

  if (section === 'watch-history') {
    const handleDeleteHistoryConfirmed = async () => {
      if (!deleteHistoryTarget) return;
      setHistoryBusy(true);
      setHistoryDialogError(null);
      setError(null);
      try {
        await adminApi.deleteWatchHistory(deleteHistoryTarget.id);
        setDeleteHistoryTarget(null);
        await loadData();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to delete watch history entry.';
        setHistoryDialogError(msg);
        setError(msg);
      } finally {
        setHistoryBusy(false);
      }
    };

    return (
      <div className="space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[#f8fafc]">Watch History</h2>
          <p className="text-xs text-[#94a3b8]">
            Chronological log of live public playback events alongside baseline demo sessions.
          </p>
        </div>

        {error && (
          <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-300">
            {error}
          </div>
        )}

        <div className="rounded-xl bg-[#131a29] border border-white/10 overflow-hidden">
          {loading ? (
            <div className="p-5 space-y-2.5">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-10 rounded bg-[#1b2436] animate-pulse" />
              ))}
            </div>
          ) : history.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <History className="w-8 h-8 text-[#64748b] mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#f8fafc]">No playback events recorded yet</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-[#94a3b8] bg-[#0e131f]/60">
                    <th className="py-3 px-4">Movie</th>
                    <th className="py-3 px-4">Viewer</th>
                    <th className="py-3 px-4">Source</th>
                    <th className="py-3 px-4">Device</th>
                    <th className="py-3 px-4 text-right">Duration</th>
                    <th className="py-3 px-4 text-right">Progress</th>
                    <th className="py-3 px-4">Timestamp</th>
                    {canModerate && <th className="py-3 px-4 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {history.map((item) => (
                    <tr key={item.id} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2.5">
                          {sanitizeSafeImageSrc(item.posterUrl) ? (
                            <img
                              src={sanitizeSafeImageSrc(item.posterUrl)}
                              alt=""
                              className="w-7 h-10 rounded object-cover bg-[#0e131f] shrink-0"
                            />
                          ) : (
                            <div className="w-7 h-10 rounded bg-[#0e131f] border border-white/10 shrink-0" />
                          )}
                          <span className="font-semibold text-[#f8fafc]">{item.movieTitle}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-[#cbd5e1]">{item.viewerLabel}</td>
                      <td className="py-2.5 px-4">
                        <span className={item.isDemo ? 'text-[#94a3b8]' : 'text-[#14b8a6] font-semibold'}>
                          {item.isDemo ? 'Demo' : 'Live'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-[#cbd5e1]">{item.deviceType}</td>
                      <td className="py-2.5 px-4 text-right text-[#cbd5e1] tabular-nums">
                        {item.durationMinutes}m
                      </td>
                      <td className="py-2.5 px-4 text-right text-[#f5b915] font-semibold tabular-nums">
                        {item.progressPercent}%
                      </td>
                      <td className="py-2.5 px-4 text-[#94a3b8] tabular-nums">
                        {item.watchedAt.slice(0, 16).replace('T', ' ')}
                      </td>
                      {canModerate && (
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setHistoryDialogError(null);
                              setDeleteHistoryTarget(item);
                            }}
                            aria-label={`Delete watch history entry for ${item.movieTitle}`}
                            className="p-1.5 rounded bg-[#1b2436] hover:bg-red-600/20 text-[#94a3b8] hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <AdminConfirmDialog
          open={Boolean(deleteHistoryTarget)}
          title="Delete Watch History Entry"
          description={
            deleteHistoryTarget
              ? `Permanently delete this playback entry for "${deleteHistoryTarget.movieTitle}" (${deleteHistoryTarget.viewerLabel})?`
              : ''
          }
          confirmLabel="Delete Entry"
          busy={historyBusy}
          error={historyDialogError}
          onConfirm={handleDeleteHistoryConfirmed}
          onCancel={() => {
            setDeleteHistoryTarget(null);
            setHistoryDialogError(null);
          }}
        />
      </div>
    );
  }

  if (section === 'reports') {
    const handleReportStatusChange = async (
      id: string,
      nextStatus: 'open' | 'resolved' | 'dismissed'
    ) => {
      setError(null);
      try {
        await adminApi.updateReportStatus(id, nextStatus);
        await loadData();
        onReportsChanged?.();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to update report status.');
      }
    };

    const handleDeleteReportConfirmed = async () => {
      if (!deleteReportTarget) return;
      setReportBusy(true);
      setReportDialogError(null);
      setError(null);
      try {
        await adminApi.deleteReport(deleteReportTarget.id);
        setDeleteReportTarget(null);
        await loadData();
        onReportsChanged?.();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to delete report.';
        setReportDialogError(msg);
        setError(msg);
      } finally {
        setReportBusy(false);
      }
    };

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#f8fafc]">User Reports</h2>
            <p className="text-xs text-[#94a3b8]">
              User-submitted playback, audio, image, share issues, and custom problem descriptions. Reports stay saved until deleted here.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748b] absolute left-3 top-2.5" aria-hidden="true" />
              <input
                type="search"
                value={reportSearch}
                onChange={(e) => setReportSearch(e.target.value)}
                aria-label="Search user reports"
                placeholder="Search movie, issue, email..."
                className="rounded-lg bg-[#131a29] border border-white/10 focus:border-[#14b8a6] pl-8 pr-3 py-2 text-xs text-[#f8fafc] placeholder:text-[#64748b] focus:outline-none w-52 sm:w-60"
              />
            </div>
            <select
              aria-label="Filter reports by status"
              value={reportFilter}
              onChange={(e) => setReportFilter(e.target.value)}
              className="rounded-lg bg-[#131a29] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
            >
              <option value="">All User Reports</option>
              <option value="open">Open</option>
              <option value="resolved">Resolved</option>
              <option value="dismissed">Dismissed</option>
            </select>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-300">
            {error}
          </div>
        )}

        <div className="rounded-xl bg-[#131a29] border border-white/10 divide-y divide-white/5">
          {loading ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-14 rounded bg-[#1b2436] animate-pulse" />
              ))}
            </div>
          ) : reports.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Flag className="w-8 h-8 text-[#64748b] mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-[#f8fafc]">No user reports found</p>
              <p className="text-xs text-[#94a3b8]">
                Reports submitted by visitors from any movie page appear here automatically.
              </p>
            </div>
          ) : (
            reports.map((rep) => {
              const issueList =
                Array.isArray(rep.issues) && rep.issues.length > 0
                  ? rep.issues
                  : rep.reason && rep.reason !== 'Other problem'
                  ? [rep.reason]
                  : [];

              return (
                <div
                  key={rep.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                >
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-[#f8fafc]">{rep.movieTitle}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold capitalize ${
                          rep.status === 'open'
                            ? 'bg-[#f5b915]/15 text-[#f5b915]'
                            : rep.status === 'resolved'
                            ? 'bg-[#16a34a]/15 text-[#86efac]'
                            : 'bg-white/5 text-[#94a3b8]'
                        }`}
                      >
                        {rep.status}
                      </span>
                      <span className="text-[11px] text-[#64748b]">
                        {rep.isDemo ? 'Demo' : 'Live'} · {rep.createdAt.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>

                    {issueList.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {issueList.map((issue) => (
                          <span
                            key={issue}
                            className="inline-flex items-center px-2.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/25 text-[11px] font-semibold text-rose-300"
                          >
                            {issue}
                          </span>
                        ))}
                      </div>
                    )}

                    {rep.details && (
                      <p className="text-xs text-[#cbd5e1] leading-relaxed bg-[#0e131f]/70 border border-white/5 rounded-lg px-3 py-2">
                        {rep.details}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#94a3b8]">
                      <span>Reporter: {rep.reporterLabel}</span>
                      {rep.reporterEmail && (
                        <a
                          href={`mailto:${rep.reporterEmail}`}
                          className="inline-flex items-center gap-1 text-[#14b8a6] hover:underline"
                        >
                          <Mail className="w-3 h-3" aria-hidden="true" />
                          <span>{rep.reporterEmail}</span>
                        </a>
                      )}
                    </div>
                  </div>

                  {canModerate && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {rep.status !== 'resolved' && (
                        <button
                          type="button"
                          onClick={() => handleReportStatusChange(rep.id, 'resolved')}
                          className="px-3 py-1.5 rounded bg-[#14b8a6] hover:brightness-110 text-[#0e131f] text-[11px] font-bold cursor-pointer"
                        >
                          Resolve
                        </button>
                      )}
                      {rep.status !== 'dismissed' && (
                        <button
                          type="button"
                          onClick={() => handleReportStatusChange(rep.id, 'dismissed')}
                          className="px-3 py-1.5 rounded bg-[#1b2436] hover:bg-[#233048] text-[11px] font-semibold text-[#cbd5e1] cursor-pointer"
                        >
                          Dismiss
                        </button>
                      )}
                      {rep.status !== 'open' && (
                        <button
                          type="button"
                          onClick={() => handleReportStatusChange(rep.id, 'open')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#1b2436] hover:bg-[#233048] text-[11px] font-semibold text-[#f5b915] cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                          <span>Reopen</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setReportDialogError(null);
                          setDeleteReportTarget(rep);
                        }}
                        aria-label={`Delete report for ${rep.movieTitle}`}
                        className="p-1.5 rounded bg-[#1b2436] hover:bg-red-600/20 text-[#94a3b8] hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <AdminConfirmDialog
          open={Boolean(deleteReportTarget)}
          title="Delete User Report"
          description={
            deleteReportTarget
              ? `Permanently delete the user report for "${deleteReportTarget.movieTitle}"? Once deleted, it cannot be recovered.`
              : ''
          }
          confirmLabel="Delete Report"
          busy={reportBusy}
          error={reportDialogError}
          onConfirm={handleDeleteReportConfirmed}
          onCancel={() => {
            setDeleteReportTarget(null);
            setReportDialogError(null);
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#f8fafc]">Notifications</h2>
          <p className="text-xs text-[#94a3b8]">
            Automated alerts for broken stream detections, viewer reports, and pending reviews.
          </p>
        </div>

        <button
          type="button"
          onClick={async () => {
            setError(null);
            try {
              await adminApi.markAllNotificationsRead();
              await loadData();
              onNotificationsChanged?.();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Unable to mark notifications read.');
            }
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#131a29] hover:bg-[#1b2436] border border-white/10 text-xs font-semibold text-[#cbd5e1] cursor-pointer"
        >
          <CheckCheck className="w-3.5 h-3.5 text-[#14b8a6]" aria-hidden="true" />
          <span>Mark All Read</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}

      <div className="rounded-xl bg-[#131a29] border border-white/10 divide-y divide-white/5">
        {loading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-14 rounded bg-[#1b2436] animate-pulse" />
            ))}
          </div>
        ) : notifications.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Bell className="w-8 h-8 text-[#64748b] mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#f8fafc]">All caught up</p>
          </div>
        ) : (
          notifications.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex items-start justify-between gap-4 ${
                n.isRead ? 'opacity-70' : 'bg-[#14b8a6]/[0.03]'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  {!n.isRead && <span className="w-2 h-2 rounded-full bg-[#f5b915]" />}
                  <span className="text-xs font-bold text-[#f8fafc]">{n.title}</span>
                  <span className="text-[11px] text-[#64748b] uppercase">{n.category}</span>
                </div>
                <p className="text-xs text-[#94a3b8]">{n.message}</p>
                <p className="text-[11px] text-[#64748b] tabular-nums">
                  {n.createdAt.slice(0, 16).replace('T', ' ')}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={async () => {
                      setError(null);
                      try {
                        await adminApi.markNotificationRead(n.id);
                        await loadData();
                        onNotificationsChanged?.();
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Unable to mark notification read.');
                      }
                    }}
                    className="px-3 py-1.5 rounded bg-[#1b2436] hover:bg-[#233048] text-[11px] font-semibold text-[#14b8a6] cursor-pointer"
                  >
                    Mark Read
                  </button>
                )}
                <button
                  type="button"
                  disabled={deletingNotificationId === n.id}
                  onClick={async () => {
                    setError(null);
                    setDeletingNotificationId(n.id);
                    try {
                      await adminApi.deleteNotification(n.id);
                      await loadData();
                      onNotificationsChanged?.();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Unable to delete notification.');
                    } finally {
                      setDeletingNotificationId(null);
                    }
                  }}
                  aria-label={`Delete notification ${n.title}`}
                  className="p-1.5 rounded bg-[#1b2436] hover:bg-red-600/20 text-[#94a3b8] hover:text-red-400 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
