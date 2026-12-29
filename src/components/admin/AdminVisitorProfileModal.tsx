import React, { useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Clock,
  Download,
  Globe,
  Link2,
  MonitorSmartphone,
  Search,
  Share2,
  ShieldAlert,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import { VisitorProfileDetail } from '../../types/admin';

interface AdminVisitorProfileModalProps {
  visitorId: string;
  onClose: () => void;
  onIpAction: (ipAddress: string, currentlyBlocked: boolean) => Promise<void>;
  onDeleteVisitor: (visitorId: string) => Promise<void>;
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}m ${rem}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const AdminVisitorProfileModal: React.FC<AdminVisitorProfileModalProps> = ({
  visitorId,
  onClose,
  onIpAction,
  onDeleteVisitor,
}) => {
  const [profile, setProfile] = useState<VisitorProfileDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'timeline' | 'sessions' | 'pages' | 'downloads' | 'shares'>('timeline');
  const [busyAction, setBusyAction] = useState(false);

  const loadProfile = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminApi.getVisitorProfile(visitorId);
      setProfile(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load visitor profile.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProfile();
  }, [visitorId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const v = profile?.visitor;
  const riskScore = Number(v?.riskScore || 0);
  const riskBarColor =
    riskScore >= 70 ? 'bg-rose-500' : riskScore >= 30 ? 'bg-amber-400' : 'bg-emerald-400';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Visitor Intelligence Profile"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
    >
      <div className="w-full max-w-5xl max-h-[90vh] bg-[#131a29] border border-white/10 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 bg-[#1a2234] border-b border-white/10 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-bold text-[#f8fafc] truncate">
              Visitor Intelligence Profile
            </h2>
            <p className="text-xs font-mono text-[#14b8a6] truncate">{visitorId}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close visitor profile"
            className="p-1.5 rounded-lg text-[#94a3b8] hover:text-[#f8fafc] hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loading ? (
            <div className="py-16 flex justify-center">
              <div className="w-7 h-7 rounded-full border-2 border-[#14b8a6] border-t-transparent animate-spin" />
            </div>
          ) : error || !v ? (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-4 text-sm text-rose-300">
              {error || 'Visitor record not found.'}
            </div>
          ) : (
            <>
              {/* Quick Badges & Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`px-2.5 py-1 rounded-md font-semibold ${
                      v.isReturning
                        ? 'bg-[#14b8a6]/15 text-[#14b8a6]'
                        : 'bg-[#f5b915]/15 text-[#f5b915]'
                    }`}
                  >
                    {v.isReturning ? 'Returning Visitor' : 'New Visitor'}
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-white/5 text-[#cbd5e1] font-mono">
                    {v.ipAddress}
                  </span>
                  {v.isLocal && (
                    <span className="px-2 py-1 rounded-md bg-slate-500/20 text-slate-300 font-semibold">
                      Local / Private
                    </span>
                  )}
                  {v.isBot && (
                    <span className="px-2 py-1 rounded-md bg-purple-500/20 text-purple-300 font-semibold">
                      Bot: {v.botName || 'Crawler'}
                    </span>
                  )}
                  {v.isTor && (
                    <span className="px-2 py-1 rounded-md bg-rose-500/25 text-rose-300 font-semibold">
                      TOR
                    </span>
                  )}
                  {v.isVpn && (
                    <span className="px-2 py-1 rounded-md bg-amber-500/20 text-amber-300 font-semibold">
                      VPN
                    </span>
                  )}
                  {v.isProxy && (
                    <span className="px-2 py-1 rounded-md bg-orange-500/20 text-orange-300 font-semibold">
                      PROXY
                    </span>
                  )}
                  {v.isHosting && (
                    <span className="px-2 py-1 rounded-md bg-sky-500/20 text-sky-300 font-semibold">
                      Hosting/DC
                    </span>
                  )}
                  {v.isIpBlocked && (
                    <span className="px-2.5 py-1 rounded-md bg-rose-500/15 text-rose-300 font-semibold">
                      IP Blocked
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={async () => {
                      setBusyAction(true);
                      try {
                        await onIpAction(v.ipAddress, Boolean(v.isIpBlocked));
                        await loadProfile();
                      } finally {
                        setBusyAction(false);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                      v.isIpBlocked
                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25'
                        : 'bg-rose-500/15 border-rose-500/30 text-rose-300 hover:bg-rose-500/25'
                    }`}
                  >
                    {v.isIpBlocked ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Unblock IP</span>
                      </>
                    ) : (
                      <>
                        <Ban className="w-3.5 h-3.5" />
                        <span>Block IP</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={async () => {
                      setBusyAction(true);
                      try {
                        await onDeleteVisitor(v.id);
                        onClose();
                      } finally {
                        setBusyAction(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/5 hover:bg-rose-500/20 border border-white/10 text-[#cbd5e1] hover:text-rose-200 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Data</span>
                  </button>
                </div>
              </div>

              {/* Risk Meter */}
              <div className="rounded-xl bg-[#0e131f] border border-white/10 p-3.5 flex flex-wrap items-center gap-4 text-xs">
                <div className="min-w-[140px]">
                  <span className="text-[#94a3b8]">IP Risk Score (Heuristic/API)</span>
                  <p className="text-lg font-bold tabular-nums text-[#f8fafc]">{riskScore} / 100</p>
                </div>
                <div className="flex-1 min-w-[160px] space-y-1.5">
                  <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${riskBarColor}`}
                      style={{ width: `${Math.max(2, Math.min(100, riskScore))}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-[#64748b]">
                    Flags: {v.riskFlags && v.riskFlags.length > 0 ? v.riskFlags.join(', ') : 'None (Clean Residential/Mobile)'}
                  </p>
                </div>
                <div className="text-right text-[11px] text-[#94a3b8] tabular-nums">
                  <p>First: <span className="text-[#f8fafc]">{v.firstVisitAt}</span></p>
                  <p>Last Seen: <span className="text-[#14b8a6]">{v.lastSeenAt || v.lastVisitAt}</span></p>
                </div>
              </div>

              {/* 4 Intelligence Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Device & Hardware */}
                <div className="rounded-xl bg-[#0e131f] border border-white/10 p-4 space-y-2.5 text-xs">
                  <div className="flex items-center gap-2 font-bold text-[#f8fafc] text-sm">
                    <MonitorSmartphone className="w-4 h-4 text-[#14b8a6]" />
                    <span>Device, OS &amp; Hardware</span>
                  </div>
                  <div className="grid grid-cols-2 gap-y-2 gap-x-3 text-[#94a3b8]">
                    <span>Brand: <strong className="text-[#f8fafc]">{v.deviceBrand !== 'Unknown' ? v.deviceBrand : 'Browser Restricted'}</strong></span>
                    <span>Model: <strong className="text-[#f8fafc]">{v.deviceModel}</strong></span>
                    <span>Type: <strong className="text-[#f8fafc]">{v.deviceType}</strong></span>
                    <span>OS: <strong className="text-[#f8fafc]">{v.osName} {v.osVersion !== 'Unknown' ? v.osVersion : ''}</strong></span>
                    <span>Browser: <strong className="text-[#f8fafc]">{v.browserName} {v.browserVersion !== 'Unknown' ? v.browserVersion : ''}</strong></span>
                    <span>Screen: <strong className="text-[#f8fafc]">{v.screenResolution}</strong></span>
                    <span>Viewport: <strong className="text-[#f8fafc]">{v.viewport || 'Unknown'}</strong></span>
                    <span>Language: <strong className="text-[#f8fafc]">{v.language || 'Unknown'}</strong></span>
                    <span>Timezone: <strong className="text-[#f8fafc]">{v.timezone || 'Unknown'}</strong></span>
                    <span>CPU Cores: <strong className="text-[#f8fafc]">{v.cpuCores ?? 'N/A'}</strong></span>
                    <span>Memory: <strong className="text-[#f8fafc]">{v.deviceMemory ? `${v.deviceMemory} GB` : 'N/A'}</strong></span>
                    <span>Touch Points: <strong className="text-[#f8fafc]">{v.touchPoints ?? 'N/A'}</strong></span>
                  </div>
                  <p className="text-[11px] text-[#64748b] break-all pt-1 border-t border-white/5">
                    UA: {v.userAgent}
                  </p>
                </div>

                {/* Network, Geo & ASN */}
                <div className="rounded-xl bg-[#0e131f] border border-white/10 p-4 space-y-2.5 text-xs">
                  <div className="flex items-center gap-2 font-bold text-[#f8fafc] text-sm">
                    <Globe className="w-4 h-4 text-[#f5b915]" />
                    <span>IP Location, ISP &amp; ASN</span>
                  </div>
                  <div className="grid grid-cols-2 gap-y-2 gap-x-3 text-[#94a3b8]">
                    <span>Country: <strong className="text-[#f8fafc]">{v.country} {v.countryCode ? `(${v.countryCode})` : ''}</strong></span>
                    <span>City: <strong className="text-[#f8fafc]">{v.city}</strong></span>
                    <span>Region: <strong className="text-[#f8fafc]">{v.region}</strong></span>
                    <span>ASN: <strong className="text-[#14b8a6] font-mono">{v.asn || 'Unknown'}</strong></span>
                    <span className="col-span-2">ISP: <strong className="text-[#f8fafc]">{v.isp}</strong></span>
                    <span className="col-span-2">Org / Provider: <strong className="text-[#f8fafc]">{v.connectionProvider}</strong></span>
                  </div>
                  <div className="pt-2 border-t border-white/5 space-y-1.5">
                    <div className="flex items-center gap-1.5 font-semibold text-[#cbd5e1]">
                      <Wifi className="w-3.5 h-3.5 text-sky-400" />
                      <span>Connection Telemetry</span>
                    </div>
                    <div className="grid grid-cols-2 gap-y-1 gap-x-3 text-[#94a3b8]">
                      <span>Type: <strong className="text-[#f8fafc]">{v.connectionType || v.networkInfo || 'Unknown'}</strong></span>
                      <span>Downlink: <strong className="text-[#f8fafc]">{v.downlink != null ? `${v.downlink} Mbps` : 'N/A'}</strong></span>
                      <span>RTT: <strong className="text-[#f8fafc]">{v.rtt != null ? `${v.rtt} ms` : 'N/A'}</strong></span>
                      <span>Data Saver: <strong className="text-[#f8fafc]">{v.saveData ? 'On' : 'Off'}</strong></span>
                    </div>
                  </div>
                  <p className="text-[11px] text-[#64748b]">
                    Approximate IP geolocation only.
                    {v.latitude !== null && v.longitude !== null
                      ? ` Approx: ${v.latitude.toFixed(2)}, ${v.longitude.toFixed(2)}.`
                      : ''}
                  </p>
                </div>

                {/* Acquisition & UTM */}
                <div className="rounded-xl bg-[#0e131f] border border-white/10 p-4 space-y-2 text-xs md:col-span-2">
                  <div className="flex items-center gap-2 font-bold text-[#f8fafc] text-sm">
                    <Link2 className="w-4 h-4 text-sky-400" />
                    <span>Acquisition, Referrer, UTM &amp; Engagement Summary</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-2 gap-x-3 text-[#94a3b8]">
                    <span>Landing Page: <strong className="text-[#f8fafc] font-mono break-all">{v.landingPage || '/'}</strong></span>
                    <span>Referrer: <strong className="text-[#f8fafc] break-all">{v.referrer || 'Direct'}</strong></span>
                    <span>UTM Source: <strong className="text-[#14b8a6]">{v.utmSource || '—'}</strong></span>
                    <span>UTM Medium: <strong className="text-[#f8fafc]">{v.utmMedium || '—'}</strong></span>
                    <span>UTM Campaign: <strong className="text-[#f5b915]">{v.utmCampaign || '—'}</strong></span>
                    <span>UTM Term: <strong className="text-[#f8fafc]">{v.utmTerm || '—'}</strong></span>
                    <span>Referral Code: <strong className="text-[#f5b915] font-mono">{v.initialReferralCode || '—'}</strong></span>
                    <span>Last Page: <strong className="text-[#f8fafc] font-mono">{v.lastPagePath}</strong></span>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-2 border-t border-white/5 text-center">
                    <div className="rounded-lg bg-white/[0.03] p-2">
                      <p className="text-[10px] text-[#94a3b8]">Visits</p>
                      <p className="text-sm font-bold text-[#f8fafc] tabular-nums">{v.totalVisits}</p>
                    </div>
                    <div className="rounded-lg bg-white/[0.03] p-2">
                      <p className="text-[10px] text-[#94a3b8]">Active Time</p>
                      <p className="text-sm font-bold text-emerald-400 tabular-nums">{formatDuration(v.totalDurationSeconds)}</p>
                    </div>
                    <div className="rounded-lg bg-white/[0.03] p-2">
                      <p className="text-[10px] text-[#94a3b8]">Watches</p>
                      <p className="text-sm font-bold text-[#14b8a6] tabular-nums">{v.totalWatches || 0}</p>
                    </div>
                    <div className="rounded-lg bg-white/[0.03] p-2">
                      <p className="text-[10px] text-[#94a3b8]">Downloads</p>
                      <p className="text-sm font-bold text-[#f5b915] tabular-nums">{v.totalDownloads}</p>
                    </div>
                    <div className="rounded-lg bg-white/[0.03] p-2">
                      <p className="text-[10px] text-[#94a3b8]">Searches</p>
                      <p className="text-sm font-bold text-sky-400 tabular-nums">{v.totalSearches || 0}</p>
                    </div>
                    <div className="rounded-lg bg-white/[0.03] p-2">
                      <p className="text-[10px] text-[#94a3b8]">Shares</p>
                      <p className="text-sm font-bold text-indigo-300 tabular-nums">{v.totalShares}</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Detail Tabs */}
              <div className="flex flex-wrap gap-1.5 border-b border-white/10 pb-2">
                {(
                  [
                    ['timeline', `Timeline (${profile.timeline.length})`],
                    ['sessions', `Sessions (${profile.sessions.length})`],
                    ['pages', `Page Views (${profile.pageViews.length})`],
                    ['downloads', `Downloads (${profile.downloads.length})`],
                    ['shares', `Shares (${profile.shares.length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveTab(key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      activeTab === key
                        ? 'bg-[#14b8a6]/15 text-[#14b8a6] border border-[#14b8a6]/30'
                        : 'text-[#94a3b8] hover:text-[#f8fafc] hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Tab Content */}
              {activeTab === 'timeline' && (
                <div className="space-y-2">
                  {profile.timeline.length === 0 ? (
                    <p className="text-xs text-[#64748b] py-4 text-center">No activity logged yet.</p>
                  ) : (
                    profile.timeline.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-start justify-between gap-3 rounded-lg bg-[#0e131f] border border-white/5 px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          {ev.eventType === 'capture_attempt' ? (
                            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          ) : ev.eventType === 'download' ? (
                            <Download className="w-4 h-4 text-[#14b8a6] shrink-0 mt-0.5" />
                          ) : ev.eventType === 'search' ? (
                            <Search className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                          ) : ev.eventType === 'share' || ev.eventType === 'referral' ? (
                            <Share2 className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
                          ) : (
                            <Clock className="w-4 h-4 text-[#94a3b8] shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <p className="text-[#f8fafc] font-medium break-words">{ev.summary}</p>
                            <p className="text-[11px] text-[#64748b] truncate">
                              {ev.pagePath}
                              {ev.detectionMethod ? ` · method: ${ev.detectionMethod}` : ''}
                            </p>
                          </div>
                        </div>
                        <span className="text-[11px] text-[#64748b] whitespace-nowrap shrink-0 tabular-nums">
                          {ev.createdAt}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'sessions' && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-[#94a3b8] border-b border-white/10">
                      <tr>
                        <th className="py-2 pr-3">Started</th>
                        <th className="py-2 pr-3">Duration</th>
                        <th className="py-2 pr-3">Pages</th>
                        <th className="py-2 pr-3">Entry</th>
                        <th className="py-2 pr-3">Ref</th>
                        <th className="py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 text-[#cbd5e1]">
                      {profile.sessions.map((s) => (
                        <tr key={s.id}>
                          <td className="py-2 pr-3 tabular-nums whitespace-nowrap">{s.startedAt}</td>
                          <td className="py-2 pr-3 tabular-nums">{formatDuration(s.durationSeconds)}</td>
                          <td className="py-2 pr-3 tabular-nums">{s.pageViews}</td>
                          <td className="py-2 pr-3 max-w-[160px] truncate">{s.entryPage}</td>
                          <td className="py-2 pr-3 font-mono text-[#f5b915]">{s.referralCode || '—'}</td>
                          <td className="py-2">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                s.isActive ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-[#94a3b8]'
                              }`}
                            >
                              {s.isActive ? 'Active' : 'Ended'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {activeTab === 'pages' && (
                <div className="space-y-1.5">
                  {profile.pageViews.map((pv) => (
                    <div
                      key={pv.id}
                      className="flex items-center justify-between gap-3 rounded-lg bg-[#0e131f] border border-white/5 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="text-[#f8fafc] font-mono truncate">{pv.pagePath}</p>
                        {pv.pageTitle && <p className="text-[11px] text-[#64748b] truncate">{pv.pageTitle}</p>}
                      </div>
                      <span className="text-[11px] text-[#64748b] whitespace-nowrap tabular-nums">{pv.createdAt}</span>
                    </div>
                  ))}
                </div>
              )}

              {activeTab === 'downloads' && (
                <div className="overflow-x-auto">
                  {profile.downloads.length === 0 ? (
                    <p className="text-xs text-[#64748b] py-4 text-center">No downloads recorded.</p>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="text-[#94a3b8] border-b border-white/10">
                        <tr>
                          <th className="py-2 pr-3">File</th>
                          <th className="py-2 pr-3">Size</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5 text-[#cbd5e1]">
                        {profile.downloads.map((d) => (
                          <tr key={d.id}>
                            <td className="py-2 pr-3 font-medium text-[#f8fafc]">{d.fileName}</td>
                            <td className="py-2 pr-3 tabular-nums">{formatBytes(d.bytesSent || d.fileSizeBytes)}</td>
                            <td className="py-2 pr-3">
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                  d.status === 'completed'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : d.status === 'aborted'
                                    ? 'bg-rose-500/15 text-rose-300'
                                    : 'bg-sky-500/15 text-sky-300'
                                }`}
                              >
                                {d.status}
                              </span>
                            </td>
                            <td className="py-2 tabular-nums whitespace-nowrap">{d.createdAt}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {activeTab === 'shares' && (
                <div className="space-y-2">
                  {profile.shares.length === 0 ? (
                    <p className="text-xs text-[#64748b] py-4 text-center">No share links generated yet.</p>
                  ) : (
                    profile.shares.map((sh) => (
                      <div
                        key={sh.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0e131f] border border-white/5 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-mono text-[#f5b915]">{sh.referralCode}</p>
                          <p className="text-[11px] text-[#94a3b8]">
                            Platform: {sh.platform} · Clicks: <strong className="text-[#f8fafc]">{sh.clicksCount}</strong>
                          </p>
                        </div>
                        <span className="text-[11px] text-[#64748b] tabular-nums">{sh.createdAt}</span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
