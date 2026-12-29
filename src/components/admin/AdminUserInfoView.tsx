import React, { useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  Bot,
  CloudUpload,
  Download,
  Eye,
  FileSpreadsheet,
  Globe,
  RefreshCw,
  Search,
  Share2,
  ShieldAlert,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import {
  BlockedIpItem,
  UserInfoOverview,
  VisitorsListResponse,
} from '../../types/admin';
import {
  auth,
  signInOwnerWithGoogle,
  syncVisitorIntelligenceToFirestore,
} from '../../lib/firebase';
import { AdminVisitorProfileModal } from './AdminVisitorProfileModal';

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

const BarSeriesList: React.FC<{
  title: string;
  items: Array<{ label: string; count: number }>;
  accentClass?: string;
}> = ({ title, items, accentClass = 'bg-[#14b8a6]' }) => {
  const max = Math.max(1, ...items.map((i) => i.count || 0));
  return (
    <div className="rounded-xl bg-[#131a29] border border-white/10 p-4 space-y-3">
      <h3 className="font-display text-sm font-bold text-[#f8fafc]">{title}</h3>
      {items.length === 0 ? (
        <p className="text-xs text-[#64748b] py-6 text-center">No data collected yet.</p>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <div key={item.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#cbd5e1] truncate pr-2">{item.label || 'Unknown'}</span>
                <span className="font-bold text-[#f8fafc] tabular-nums">{item.count}</span>
              </div>
              <div className="h-2 rounded-full bg-[#0e131f] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${accentClass}`}
                  style={{ width: `${Math.max(4, Math.round((item.count / max) * 100))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const TimeSeriesSvgChart: React.FC<{
  data: Array<{ label: string; visits: number; uniqueVisitors: number }>;
}> = ({ data }) => {
  if (data.length === 0) {
    return <p className="text-xs text-[#64748b] py-12 text-center">No session history yet.</p>;
  }
  const width = 760;
  const height = 210;
  const padX = 28;
  const padTop = 18;
  const padBottom = 34;
  const chartW = width - padX * 2;
  const chartH = height - padTop - padBottom;
  const maxVal = Math.max(1, ...data.map((d) => Math.max(d.visits, d.uniqueVisitors)));
  const stepX = chartW / Math.max(1, data.length);
  const barW = Math.max(8, Math.min(28, stepX * 0.48));

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto min-w-[460px]" role="img" aria-label="Visitors trend chart">
        {[0, 0.5, 1].map((ratio) => {
          const y = padTop + chartH * (1 - ratio);
          return (
            <g key={ratio}>
              <line x1={padX} y1={y} x2={width - padX} y2={y} stroke="rgba(255,255,255,0.08)" strokeDasharray="3 4" />
              <text x={padX - 6} y={y + 4} textAnchor="end" fontSize="10" fill="#64748b">
                {Math.round(maxVal * ratio)}
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const cx = padX + stepX * i + stepX / 2;
          const barH = Math.max(2, (d.visits / maxVal) * chartH);
          const uniqueH = Math.max(2, (d.uniqueVisitors / maxVal) * chartH);
          return (
            <g key={d.label}>
              <rect
                x={cx - barW / 2}
                y={padTop + chartH - barH}
                width={barW}
                height={barH}
                rx={4}
                fill="#14b8a6"
                fillOpacity="0.85"
              >
                <title>{`${d.label}: ${d.visits} visits, ${d.uniqueVisitors} unique`}</title>
              </rect>
              <rect
                x={cx - barW / 4}
                y={padTop + chartH - uniqueH}
                width={barW / 2}
                height={uniqueH}
                rx={3}
                fill="#f5b915"
              />
              <text x={cx} y={height - 12} textAnchor="middle" fontSize="10" fill="#94a3b8">
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const AdminUserInfoView: React.FC = () => {
  const [subTab, setSubTab] = useState<'overview' | 'visitors' | 'downloads' | 'referrals' | 'blocked'>('overview');
  const [chartRange, setChartRange] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [hideBots, setHideBots] = useState(true);

  const [overview, setOverview] = useState<UserInfoOverview | null>(null);
  const [visitorsRes, setVisitorsRes] = useState<VisitorsListResponse | null>(null);
  const [downloads, setDownloads] = useState<Array<Record<string, unknown>>>([]);
  const [captureEvents, setCaptureEvents] = useState<Array<Record<string, unknown>>>([]);
  const [sharesData, setSharesData] = useState<{ shares: Array<Record<string, unknown>>; referrals: Array<Record<string, unknown>> }>({
    shares: [],
    referrals: [],
  });
  const [blockedIps, setBlockedIps] = useState<BlockedIpItem[]>([]);

  const [search, setSearch] = useState('');
  const [deviceFilter, setDeviceFilter] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [riskFilter, setRiskFilter] = useState('');
  const [visitorType, setVisitorType] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);

  const [manualIp, setManualIp] = useState('');
  const [manualReason, setManualReason] = useState('');
  const [selectedVisitorId, setSelectedVisitorId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const flash = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3200);
  };

  const loadOverviewAndVisitors = async (targetPage = page, nextHideBots = hideBots) => {
    setLoading(true);
    setError(null);
    try {
      const [ov, vis, blk] = await Promise.all([
        adminApi.getUserInfoOverview(nextHideBots),
        adminApi.getVisitors({
          search,
          deviceType: deviceFilter,
          country: countryFilter,
          dateFrom,
          dateTo,
          hideBots: nextHideBots,
          riskFilter,
          visitorType,
          page: targetPage,
          pageSize: 15,
        }),
        adminApi.getBlockedIps(),
      ]);
      setOverview(ov);
      setVisitorsRes(vis);
      setBlockedIps(blk.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load visitor intelligence.');
    } finally {
      setLoading(false);
    }
  };

  const loadDownloadsAndCapture = async () => {
    try {
      const [dl, cap] = await Promise.all([
        adminApi.getVisitorDownloads(),
        adminApi.getCaptureEvents(),
      ]);
      setDownloads(dl.items || []);
      setCaptureEvents(cap.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load downloads/capture logs.');
    }
  };

  const loadShares = async () => {
    try {
      const res = await adminApi.getVisitorShares();
      setSharesData({ shares: res.shares || [], referrals: res.referrals || [] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load referral analytics.');
    }
  };

  useEffect(() => {
    loadOverviewAndVisitors(1, hideBots);
  }, [hideBots]);

  useEffect(() => {
    if (subTab === 'downloads') loadDownloadsAndCapture();
    if (subTab === 'referrals') loadShares();
  }, [subTab]);

  const handleToggleIpBlock = async (ipAddress: string, currentlyBlocked: boolean) => {
    setError(null);
    try {
      if (currentlyBlocked) {
        const entry = blockedIps.find((b) => b.ipAddress === ipAddress);
        if (entry) {
          await adminApi.unblockIp(entry.id);
          flash(`Unblocked IP ${ipAddress}.`);
        }
      } else {
        await adminApi.blockIp(ipAddress, 'Blocked from USER INFO panel');
        flash(`Blocked IP ${ipAddress}. Storefront access denied (403).`);
      }
      await loadOverviewAndVisitors(page);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'IP block action failed.');
    }
  };

  const handleDeleteVisitor = async (visitorId: string) => {
    setError(null);
    try {
      await adminApi.deleteVisitor(visitorId);
      flash('Visitor data permanently deleted.');
      await loadOverviewAndVisitors(page);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete visitor data.');
    }
  };

  const handleManualBlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualIp.trim()) return;
    setError(null);
    try {
      await adminApi.blockIp(manualIp.trim(), manualReason.trim() || 'Blocked manually by owner');
      setManualIp('');
      setManualReason('');
      flash('IP address added to blocklist.');
      await loadOverviewAndVisitors(page);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid IP address.');
    }
  };

  const handleExportCsv = async () => {
    try {
      const csv = await adminApi.exportVisitorsCsv(hideBots);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `seniflex-visitors-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      flash('Visitors CSV exported safely.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed.');
    }
  };

  const handleSyncToFirestore = async () => {
    setSyncingCloud(true);
    setError(null);
    try {
      if (!auth.currentUser) {
        await signInOwnerWithGoogle();
      }
      const list = visitorsRes?.items || [];
      const res = await syncVisitorIntelligenceToFirestore({
        visitors: list.map((v) => ({
          visitorId: v.id,
          ipAddress: v.ipAddress,
          deviceBrand: v.deviceBrand,
          deviceModel: v.deviceModel,
          deviceType: v.deviceType,
          osName: v.osName,
          osVersion: v.osVersion,
          browserName: v.browserName,
          browserVersion: v.browserVersion,
          country: v.country,
          countryCode: v.countryCode,
          city: v.city,
          region: v.region,
          isp: v.isp,
          totalVisits: v.totalVisits,
          totalPageViews: v.totalPageViews,
          totalDownloads: v.totalDownloads,
          totalShares: v.totalShares,
          isReturning: v.isReturning,
        })),
        blockedIps: blockedIps.map((b) => ({
          id: b.id,
          ipAddress: b.ipAddress,
          reason: b.reason,
        })),
      });
      flash(`Synced ${res.syncedVisitors} visitors & ${res.syncedBlockedIps} blocked IPs to Firestore.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cloud sync failed.');
    } finally {
      setSyncingCloud(false);
    }
  };

  const k = overview?.kpis;
  const kpiCards = k
    ? [
        { label: 'Unique Visitors', value: k.totalUniqueVisitors, accent: 'text-[#14b8a6]' },
        { label: "Today's Visitors", value: k.todayVisitors, accent: 'text-[#f5b915]' },
        { label: 'Active Now (2m)', value: k.activeVisitorsNow, accent: 'text-emerald-400' },
        { label: 'Returning / New', value: `${k.returningVisitors} / ${k.newVisitors}`, accent: 'text-sky-400' },
        { label: 'Total Visits', value: k.totalVisits, accent: 'text-[#14b8a6]' },
        { label: 'Avg Active Time', value: formatDuration(k.avgDurationSeconds), accent: 'text-emerald-300' },
        { label: 'VPN / Proxy / Tor', value: k.vpnProxyVisitors || 0, accent: 'text-amber-400' },
        { label: 'High Risk (≥50)', value: k.highRiskVisitors || 0, accent: 'text-rose-400' },
        { label: 'Watches / Searches', value: `${k.totalWatches || 0} / ${k.totalSearches || 0}`, accent: 'text-indigo-300' },
        { label: 'Downloads / Shares', value: `${k.totalDownloads} / ${k.totalShares}`, accent: 'text-[#f5b915]' },
      ]
    : [];

  const activeTimeSeries =
    chartRange === 'daily'
      ? overview?.charts.dailySeries || []
      : chartRange === 'weekly'
      ? overview?.charts.weeklySeries || []
      : overview?.charts.monthlySeries || [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-[#f8fafc] flex items-center gap-2">
            <Users className="w-5 h-5 text-[#14b8a6]" />
            <span>USER INFO — Visitor Intelligence</span>
          </h2>
          <p className="text-xs text-[#94a3b8] mt-0.5">
            IP/ASN geo, VPN/Proxy/Tor risk scoring, Client Hints device intel, accurate active time, UTM tags, events &amp; bot filtering.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPage(1);
              setHideBots((prev) => !prev);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
              hideBots
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-purple-500/15 border-purple-500/35 text-purple-300'
            }`}
          >
            <Bot className="w-3.5 h-3.5" />
            <span>
              {hideBots ? 'Hide Bots & Local: ON' : 'Showing Bots & Local'}
              {k ? ` (${(k.botsCount || 0) + (k.localCount || 0)})` : ''}
            </span>
          </button>
          <button
            type="button"
            disabled={syncingCloud}
            onClick={handleSyncToFirestore}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#14b8a6]/15 hover:bg-[#14b8a6]/25 border border-[#14b8a6]/30 text-xs font-semibold text-[#14b8a6] cursor-pointer disabled:opacity-50"
          >
            <CloudUpload className="w-3.5 h-3.5" />
            <span>{syncingCloud ? 'Syncing…' : 'Sync to Firestore'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-[#f8fafc] cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#f5b915]" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => loadOverviewAndVisitors(page)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-[#cbd5e1] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="rounded-lg bg-[#14b8a6]/15 border border-[#14b8a6]/30 px-4 py-2 text-xs font-semibold text-[#14b8a6]">
          {feedback}
        </div>
      )}
      {error && (
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-4 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Sub Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-white/10 pb-2">
        {(
          [
            ['overview', 'Overview & Charts', Activity],
            ['visitors', `Visitors (${visitorsRes?.total || 0})`, Users],
            ['downloads', 'Downloads & Capture', Download],
            ['referrals', 'Shares & Referrals', Share2],
            ['blocked', `Blocked IPs (${blockedIps.length})`, Ban],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              subTab === key
                ? 'bg-[#14b8a6]/15 text-[#14b8a6] border border-[#14b8a6]/30'
                : 'text-[#94a3b8] hover:text-[#f8fafc] hover:bg-white/5 border border-transparent'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {loading && !overview ? (
        <div className="py-16 flex justify-center">
          <div className="w-7 h-7 rounded-full border-2 border-[#14b8a6] border-t-transparent animate-spin" />
        </div>
      ) : null}

      {/* OVERVIEW & CHARTS */}
      {subTab === 'overview' && overview && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {kpiCards.map((card) => (
              <div
                key={card.label}
                className="rounded-xl bg-[#131a29] border border-white/10 p-3.5 space-y-1"
              >
                <p className="text-[11px] font-medium text-[#94a3b8] truncate">{card.label}</p>
                <p className={`text-xl font-bold tabular-nums ${card.accent}`}>{card.value}</p>
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-[#f8fafc]">
                  Visitor Traffic Trend
                </h3>
                <p className="text-[11px] text-[#94a3b8]">
                  Teal = Total visits · Gold = Unique visitors {hideBots ? '(bots & local IPs excluded)' : '(including bots & local)'}
                </p>
              </div>
              <div className="flex gap-1 bg-[#0e131f] p-1 rounded-lg border border-white/5">
                {(['daily', 'weekly', 'monthly'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setChartRange(r)}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold capitalize cursor-pointer ${
                      chartRange === r ? 'bg-[#14b8a6] text-[#0e131f]' : 'text-[#94a3b8] hover:text-[#f8fafc]'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
            <TimeSeriesSvgChart data={activeTimeSeries} />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <BarSeriesList title="Device Brands" items={overview.charts.deviceBrands} accentClass="bg-[#14b8a6]" />
            <BarSeriesList title="Browsers" items={overview.charts.browsers} accentClass="bg-[#f5b915]" />
            <BarSeriesList title="Countries (Approx.)" items={overview.charts.countries} accentClass="bg-sky-400" />
            <BarSeriesList title="Top ISPs / Networks" items={overview.charts.isps || overview.charts.downloadStats} accentClass="bg-emerald-400" />
          </div>

          <div className="rounded-xl bg-[#0e131f] border border-white/10 p-4 flex items-start gap-3 text-xs text-[#94a3b8]">
            <ShieldAlert className="w-4 h-4 text-[#f5b915] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              <strong className="text-[#f8fafc]">Honesty &amp; Privacy Note:</strong> Desktop OEM brands (HP/Dell/Lenovo) are restricted by modern browsers and shown honestly as <strong className="text-[#f8fafc]">Unknown</strong> unless exposed via UA/Client Hints. IP VPN/Proxy/Tor risk scores combine ASN/ISP heuristics with optional server-side IPinfo API data. Approximate city/country/ISP only — never an exact home address.
            </p>
          </div>
        </div>
      )}

      {/* VISITORS TABLE */}
      {subTab === 'visitors' && (
        <div className="space-y-4">
          <div className="rounded-xl bg-[#131a29] border border-white/10 p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[210px]">
                <Search className="w-4 h-4 text-[#64748b] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (setPage(1), loadOverviewAndVisitors(1))}
                  placeholder="Search ID, IP, ISP, ASN, city, brand, browser, UTM…"
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 pl-9 pr-3 py-2 text-xs text-[#f8fafc] focus:border-[#14b8a6] focus:outline-none"
                />
              </div>
              <select
                value={deviceFilter}
                onChange={(e) => setDeviceFilter(e.target.value)}
                className="rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
              >
                <option value="">All Devices</option>
                <option value="Mobile">Mobile</option>
                <option value="Desktop">Desktop</option>
                <option value="Tablet">Tablet</option>
                <option value="Smart TV">Smart TV</option>
              </select>
              <select
                value={countryFilter}
                onChange={(e) => setCountryFilter(e.target.value)}
                className="rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
              >
                <option value="">All Countries</option>
                {(visitorsRes?.filterOptions.countries || []).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select
                value={riskFilter}
                onChange={(e) => setRiskFilter(e.target.value)}
                className="rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
              >
                <option value="">All Risk Levels</option>
                <option value="vpn-proxy">VPN / Proxy / Tor / Hosting</option>
                <option value="high-risk">High Risk (≥50)</option>
                <option value="clean">Clean Residential / Mobile</option>
              </select>
              <select
                value={visitorType}
                onChange={(e) => setVisitorType(e.target.value)}
                className="rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
              >
                <option value="">New &amp; Returning</option>
                <option value="new">New Only</option>
                <option value="returning">Returning Only</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[#94a3b8]">
                <span>From</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="rounded-lg bg-[#0e131f] border border-white/10 px-2.5 py-1.5 text-xs text-[#f8fafc]"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[#94a3b8]">
                <span>To</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="rounded-lg bg-[#0e131f] border border-white/10 px-2.5 py-1.5 text-xs text-[#f8fafc]"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setPage(1);
                  loadOverviewAndVisitors(1);
                }}
                className="px-4 py-1.5 rounded-lg bg-[#14b8a6] text-[#0e131f] font-bold text-xs cursor-pointer"
              >
                Apply Filters
              </button>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setDeviceFilter('');
                  setCountryFilter('');
                  setRiskFilter('');
                  setVisitorType('');
                  setDateFrom('');
                  setDateTo('');
                  setPage(1);
                  setTimeout(() => loadOverviewAndVisitors(1), 0);
                }}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[#cbd5e1] text-xs cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="rounded-xl bg-[#131a29] border border-white/10 overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[1060px]">
              <thead className="bg-[#1a2234] text-[#94a3b8] border-b border-white/10">
                <tr>
                  <th className="py-3 px-3">Visitor</th>
                  <th className="py-3 px-3">IP &amp; Risk</th>
                  <th className="py-3 px-3">Location / ISP / ASN</th>
                  <th className="py-3 px-3">Device / OS</th>
                  <th className="py-3 px-3">Browser / Screen</th>
                  <th className="py-3 px-3">Source / UTM</th>
                  <th className="py-3 px-2 text-right">Visits</th>
                  <th className="py-3 px-2 text-center">Events</th>
                  <th className="py-3 px-2 text-right">Active</th>
                  <th className="py-3 px-3">Last Seen</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-[#cbd5e1]">
                {(visitorsRes?.items || []).length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-10 text-center text-[#64748b]">
                      {hideBots
                        ? 'No public human visitors match filters yet. Toggle "Hide Bots & Local" OFF to inspect local/bot test traffic.'
                        : 'No visitors match your filter criteria.'}
                    </td>
                  </tr>
                ) : (
                  (visitorsRes?.items || []).map((v) => {
                    const risk = Number(v.riskScore || 0);
                    return (
                      <tr key={v.id} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 px-3">
                          <p className="font-mono text-[#14b8a6] text-[11px] truncate max-w-[125px]">{v.id}</p>
                          <div className="flex items-center gap-1 mt-0.5">
                            <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold ${v.isReturning ? 'bg-[#14b8a6]/15 text-[#14b8a6]' : 'bg-[#f5b915]/15 text-[#f5b915]'}`}>
                              {v.isReturning ? 'Returning' : 'New'}
                            </span>
                            {v.isBot && (
                              <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 text-[9.5px] font-semibold">
                                BOT
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="font-mono text-[11px] text-[#f8fafc]">{v.ipAddress}</p>
                          <div className="flex flex-wrap items-center gap-1 mt-0.5">
                            {v.isLocal ? (
                              <span className="px-1.5 py-0.5 rounded bg-slate-500/20 text-slate-300 text-[9.5px] font-semibold">Local</span>
                            ) : risk >= 50 ? (
                              <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[9.5px] font-semibold tabular-nums">Risk {risk}</span>
                            ) : risk > 0 ? (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9.5px] font-semibold tabular-nums">Risk {risk}</span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[9.5px] font-semibold">Clean</span>
                            )}
                            {v.isTor && <span className="px-1 rounded bg-rose-500/30 text-rose-200 text-[9px] font-bold">TOR</span>}
                            {v.isVpn && <span className="px-1 rounded bg-amber-500/25 text-amber-200 text-[9px] font-bold">VPN</span>}
                            {v.isProxy && <span className="px-1 rounded bg-orange-500/25 text-orange-200 text-[9px] font-bold">PRX</span>}
                            {v.isHosting && <span className="px-1 rounded bg-sky-500/25 text-sky-200 text-[9px] font-bold">DC</span>}
                            {v.isIpBlocked && <span className="px-1 rounded bg-rose-600/30 text-rose-200 text-[9px] font-bold">BLK</span>}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="inline-flex items-center gap-1 text-[#f8fafc]">
                            <Globe className="w-3 h-3 text-[#f5b915] shrink-0" />
                            <span className="truncate max-w-[140px]">
                              {v.city !== 'Unknown' ? `${v.city}, ` : ''}{v.country}
                            </span>
                          </span>
                          <p className="text-[10px] text-[#64748b] truncate max-w-[165px]">
                            {v.isp}{v.asn ? ` · ${v.asn}` : ''}
                          </p>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="inline-flex items-center gap-1 text-[#f8fafc] font-medium">
                            <Smartphone className="w-3 h-3 text-[#94a3b8] shrink-0" />
                            {v.deviceBrand !== 'Unknown' ? v.deviceBrand : v.deviceType}
                          </span>
                          <p className="text-[10px] text-[#64748b] truncate max-w-[145px]">
                            {v.osName} {v.osVersion !== 'Unknown' ? v.osVersion : ''}
                          </p>
                        </td>
                        <td className="py-2.5 px-3">
                          <p className="text-[#f8fafc]">{v.browserName}</p>
                          <p className="text-[10px] text-[#64748b]">{v.screenResolution} · {v.connectionType || v.networkInfo || 'N/A'}</p>
                        </td>
                        <td className="py-2.5 px-3 max-w-[130px]">
                          <p className="text-[#cbd5e1] truncate text-[11px]">
                            {v.utmSource ? `utm: ${v.utmSource}` : v.referrer ? v.referrer.replace(/^https?:\/\//, '').slice(0, 26) : 'Direct'}
                          </p>
                          {v.utmCampaign && (
                            <p className="text-[10px] text-[#f5b915] truncate">{v.utmCampaign}</p>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums font-semibold text-[#f8fafc]">{v.totalVisits}</td>
                        <td className="py-2.5 px-2 text-center text-[10px] whitespace-nowrap">
                          <span className="text-[#14b8a6]" title="Watches">W:{v.totalWatches || 0}</span>{' '}
                          <span className="text-[#f5b915]" title="Downloads">D:{v.totalDownloads}</span>{' '}
                          <span className="text-sky-400" title="Searches">S:{v.totalSearches || 0}</span>
                        </td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-emerald-300">{formatDuration(v.totalDurationSeconds)}</td>
                        <td className="py-2.5 px-3 text-[10px] text-[#94a3b8] whitespace-nowrap tabular-nums">
                          {(v.lastSeenAt || v.lastVisitAt || '').slice(5, 16)}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-1">
                          <button
                            type="button"
                            onClick={() => setSelectedVisitorId(v.id)}
                            aria-label={`View visitor ${v.id}`}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-[#14b8a6]/20 text-[#14b8a6] cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleIpBlock(v.ipAddress, Boolean(v.isIpBlocked))}
                            aria-label={v.isIpBlocked ? `Unblock IP ${v.ipAddress}` : `Block IP ${v.ipAddress}`}
                            className={`p-1.5 rounded-lg cursor-pointer ${
                              v.isIpBlocked
                                ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                                : 'bg-rose-500/10 text-rose-300 hover:bg-rose-500/25'
                            }`}
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteVisitor(v.id)}
                            aria-label={`Delete visitor ${v.id}`}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 text-[#94a3b8] hover:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {visitorsRes && visitorsRes.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-[#94a3b8]">
              <span>
                Page {visitorsRes.page} of {visitorsRes.totalPages} ({visitorsRes.total} total)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => {
                    const next = page - 1;
                    setPage(next);
                    loadOverviewAndVisitors(next);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= visitorsRes.totalPages}
                  onClick={() => {
                    const next = page + 1;
                    setPage(next);
                    loadOverviewAndVisitors(next);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* DOWNLOADS & CAPTURE EVENTS */}
      {subTab === 'downloads' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl bg-[#131a29] border border-white/10 p-4 space-y-3 overflow-x-auto">
            <h3 className="font-display text-sm font-bold text-[#f8fafc]">
              Verified Download History
            </h3>
            {downloads.length === 0 ? (
              <p className="text-xs text-[#64748b] py-6 text-center">No download events yet.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="text-[#94a3b8] border-b border-white/10">
                  <tr>
                    <th className="py-2 pr-2">File</th>
                    <th className="py-2 pr-2">Status</th>
                    <th className="py-2">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-[#cbd5e1]">
                  {downloads.map((d) => (
                    <tr key={String(d.id)}>
                      <td className="py-2 pr-2">
                        <p className="font-medium text-[#f8fafc] truncate max-w-[200px]">{String(d.fileName)}</p>
                        <p className="text-[10px] text-[#64748b] font-mono">{String(d.ipAddress || '')} · {String(d.country || '')}</p>
                      </td>
                      <td className="py-2 pr-2">
                        <span className="px-2 py-0.5 rounded bg-white/5 text-[10px] font-semibold">
                          {String(d.status)}
                        </span>
                      </td>
                      <td className="py-2 text-[11px] tabular-nums whitespace-nowrap">{String(d.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="rounded-xl bg-[#131a29] border border-white/10 p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-[#f8fafc]">
              Browser-Supported Capture / Copy Events
            </h3>
            <p className="text-[11px] text-[#94a3b8]">
              Only browser-observable events are logged (in-player Capture, PrintScreen key, screen-share API, copy). External cameras/OS shortcuts cannot be detected.
            </p>
            {captureEvents.length === 0 ? (
              <p className="text-xs text-[#64748b] py-6 text-center">No capture events recorded.</p>
            ) : (
              <div className="space-y-2 max-h-[360px] overflow-y-auto">
                {captureEvents.map((ev) => (
                  <div key={String(ev.id)} className="rounded-lg bg-[#0e131f] border border-white/5 px-3 py-2 text-xs">
                    <p className="text-[#f8fafc] font-medium">{String(ev.summary)}</p>
                    <p className="text-[10px] text-[#64748b] mt-0.5">
                      Method: <span className="text-[#f5b915]">{String(ev.detectionMethod)}</span> · IP: {String(ev.ipAddress || 'Unknown')} · {String(ev.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SHARES & REFERRALS */}
      {subTab === 'referrals' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl bg-[#131a29] border border-white/10 p-4 space-y-3 overflow-x-auto">
            <h3 className="font-display text-sm font-bold text-[#f8fafc]">Tracked Share Links</h3>
            {sharesData.shares.length === 0 ? (
              <p className="text-xs text-[#64748b] py-6 text-center">No shared links created yet.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="text-[#94a3b8] border-b border-white/10">
                  <tr>
                    <th className="py-2 pr-2">Code</th>
                    <th className="py-2 pr-2">Platform</th>
                    <th className="py-2 pr-2 text-right">Clicks</th>
                    <th className="py-2 text-right">Conv.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-[#cbd5e1]">
                  {sharesData.shares.map((s) => (
                    <tr key={String(s.id)}>
                      <td className="py-2 pr-2 font-mono text-[#f5b915]">{String(s.referralCode)}</td>
                      <td className="py-2 pr-2">{String(s.platform)}</td>
                      <td className="py-2 pr-2 text-right tabular-nums">{String(s.clicksCount)}</td>
                      <td className="py-2 text-right tabular-nums text-[#14b8a6]">{String(s.conversions || 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="rounded-xl bg-[#131a29] border border-white/10 p-4 space-y-3 overflow-x-auto">
            <h3 className="font-display text-sm font-bold text-[#f8fafc]">Referral Visits</h3>
            {sharesData.referrals.length === 0 ? (
              <p className="text-xs text-[#64748b] py-6 text-center">No referral visits yet.</p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="text-[#94a3b8] border-b border-white/10">
                  <tr>
                    <th className="py-2 pr-2">Code</th>
                    <th className="py-2 pr-2">Visitor</th>
                    <th className="py-2">Converted</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-[#cbd5e1]">
                  {sharesData.referrals.map((r) => (
                    <tr key={String(r.id)}>
                      <td className="py-2 pr-2 font-mono text-[#f5b915]">{String(r.referralCode)}</td>
                      <td className="py-2 pr-2">{r.isNewVisitor ? 'New' : 'Returning'}</td>
                      <td className="py-2">{r.converted ? 'Yes' : 'No'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* BLOCKED IPS */}
      {subTab === 'blocked' && (
        <div className="space-y-4">
          <form
            onSubmit={handleManualBlockSubmit}
            className="rounded-xl bg-[#131a29] border border-white/10 p-4 flex flex-wrap items-end gap-3"
          >
            <div className="space-y-1 flex-1 min-w-[180px]">
              <label htmlFor="block-ip-input" className="text-xs font-semibold text-[#cbd5e1]">
                IP Address to Block (IPv4 / IPv6)
              </label>
              <input
                id="block-ip-input"
                type="text"
                required
                value={manualIp}
                onChange={(e) => setManualIp(e.target.value)}
                placeholder="e.g. 203.0.113.42"
                className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] font-mono focus:border-rose-400 focus:outline-none"
              />
            </div>
            <div className="space-y-1 flex-1 min-w-[220px]">
              <label htmlFor="block-ip-reason" className="text-xs font-semibold text-[#cbd5e1]">
                Reason
              </label>
              <input
                id="block-ip-reason"
                type="text"
                value={manualReason}
                onChange={(e) => setManualReason(e.target.value)}
                placeholder="Abuse / scraping / spam"
                className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:border-rose-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-500 hover:bg-rose-600 text-white font-bold text-xs cursor-pointer"
            >
              <Ban className="w-3.5 h-3.5" />
              <span>Block IP</span>
            </button>
          </form>

          <div className="rounded-xl bg-[#131a29] border border-white/10 overflow-hidden">
            {blockedIps.length === 0 ? (
              <p className="py-10 text-center text-xs text-[#64748b]">No IP addresses are currently blocked.</p>
            ) : (
              <div className="divide-y divide-white/5">
                {blockedIps.map((b) => (
                  <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                    <div>
                      <p className="font-mono font-bold text-rose-300">{b.ipAddress}</p>
                      <p className="text-[11px] text-[#94a3b8]">
                        {b.reason} · Blocked by {b.blockedBy} · {b.createdAt}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleIpBlock(b.ipAddress, true)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 font-semibold text-xs cursor-pointer"
                    >
                      Unblock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {selectedVisitorId && (
        <AdminVisitorProfileModal
          visitorId={selectedVisitorId}
          onClose={() => setSelectedVisitorId(null)}
          onIpAction={handleToggleIpBlock}
          onDeleteVisitor={handleDeleteVisitor}
        />
      )}
    </div>
  );
};
