import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Clock,
  Eye,
  Film,
  FileText,
  Link2Off,
  Plus,
  Sparkles,
  Users,
} from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import { AdminSectionKey, DashboardData } from '../../types/admin';
import { formatWatchHours, sanitizeSafeImageSrc } from '../../utils/adminLogic';

interface AdminDashboardOverviewProps {
  onNavigate: (section: AdminSectionKey) => void;
}

export const AdminDashboardOverview: React.FC<AdminDashboardOverviewProps> = ({
  onNavigate,
}) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getDashboard();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="h-28 rounded-xl bg-[#131a29] border border-white/10 animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-64 rounded-xl bg-[#131a29] border border-white/10 animate-pulse" />
          <div className="h-64 rounded-xl bg-[#131a29] border border-white/10 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl bg-[#131a29] border border-red-500/30 p-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-red-400 shrink-0" aria-hidden="true" />
          <p className="text-sm text-[#f8fafc]">{error || 'Dashboard data unavailable.'}</p>
        </div>
        <button
          type="button"
          onClick={loadDashboard}
          className="px-4 py-2 rounded-lg bg-[#1b2436] hover:bg-[#1f293d] border border-white/10 text-xs font-semibold text-[#f8fafc] cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const totalViewsCombined = data.live.liveWatchEvents + data.demo.catalogBaselineViews;
  const totalWatchCombinedMinutes =
    data.live.liveWatchMinutes + data.demo.catalogBaselineWatchHours * 60;
  const totalUsersCombined = data.live.realUsers + data.demo.demoUsers;

  const statCards = [
    {
      label: 'Total Movies',
      value: data.live.totalMovies.toLocaleString(),
      source: 'Live Database',
      sub: `${data.live.publishedMovies} published · ${data.live.draftMovies} draft`,
      Icon: Film,
      accent: 'text-[#14b8a6]',
    },
    {
      label: 'Published Movies',
      value: data.live.publishedMovies.toLocaleString(),
      source: 'Live Database',
      sub: 'Visible on public storefront',
      Icon: Sparkles,
      accent: 'text-[#16a34a]',
    },
    {
      label: 'Draft Movies',
      value: data.live.draftMovies.toLocaleString(),
      source: 'Live Database',
      sub: 'Pending review or hidden',
      Icon: FileText,
      accent: 'text-[#f5b915]',
    },
    {
      label: 'Total Users',
      value: totalUsersCombined.toLocaleString(),
      source: data.demo.demoUsers > 0 ? `${data.live.realUsers} Live · ${data.demo.demoUsers} Demo` : 'Live Database',
      sub: 'Registered streaming accounts',
      Icon: Users,
      accent: 'text-[#14b8a6]',
    },
    {
      label: 'Total Views',
      value: totalViewsCombined.toLocaleString(),
      source: data.demo.catalogBaselineViews > 0 ? `${data.live.liveWatchEvents} Live · ${data.demo.catalogBaselineViews.toLocaleString()} Catalog` : 'Live Database',
      sub: 'Playback starts recorded',
      Icon: Eye,
      accent: 'text-[#14b8a6]',
    },
    {
      label: 'Total Watch Time',
      value: formatWatchHours(totalWatchCombinedMinutes),
      source: data.demo.catalogBaselineWatchHours > 0 ? `${formatWatchHours(data.live.liveWatchMinutes)} Live · ${data.demo.catalogBaselineWatchHours.toLocaleString()}h Catalog` : 'Live Database',
      sub: 'Cumulative playback hours',
      Icon: Clock,
      accent: 'text-[#f5b915]',
    },
    {
      label: 'Broken Video Links',
      value: data.live.brokenVideoLinks.toLocaleString(),
      source: 'Live Stream Check',
      sub: data.live.brokenVideoLinks > 0 ? 'Requires URL replacement' : 'All probed streams healthy',
      Icon: Link2Off,
      accent: data.live.brokenVideoLinks > 0 ? 'text-red-400' : 'text-[#16a34a]',
    },
    {
      label: 'Recently Added Movies',
      value: data.live.recentlyAddedMovies.toLocaleString(),
      source: 'Cloud & Database',
      sub: 'Recent catalog entries',
      Icon: Plus,
      accent: 'text-[#f5b915]',
    },
  ];

  const maxViews = Math.max(1, ...data.growthChart.map((d) => d.views));
  const maxGrowth = Math.max(1, ...data.growthChart.map((d) => d.newMovies + d.newUsers));

  return (
    <div className="space-y-6">
      {/* Header action strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#f8fafc]">
            Platform Overview
          </h2>
          <p className="text-xs text-[#94a3b8]">
            Live catalog metrics synced permanently with Cloud storage.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('videos')}
            className="px-3.5 py-2 rounded-lg bg-[#131a29] hover:bg-[#1b2436] border border-white/10 text-xs font-semibold text-[#cbd5e1] cursor-pointer whitespace-nowrap"
          >
            Check Streams
          </button>
          <button
            type="button"
            onClick={() => onNavigate('add-movie')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#14b8a6] hover:brightness-110 text-xs font-bold text-[#0e131f] cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add New Movie</span>
          </button>
        </div>
      </div>

      {/* 8 KPI Cards */}
      <section aria-label="Dashboard statistics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((card) => {
          const Icon = card.Icon;
          return (
            <div
              key={card.label}
              className="rounded-xl bg-[#131a29] border border-white/10 p-4 flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#94a3b8]">{card.label}</span>
                <Icon className={`w-4 h-4 ${card.accent} shrink-0`} aria-hidden="true" />
              </div>
              <div className="font-display text-2xl font-bold text-[#f8fafc] tabular-nums">
                {card.value}
              </div>
              <div className="space-y-0.5 border-t border-white/5 pt-2">
                <p className="text-[11px] font-semibold text-[#14b8a6] tabular-nums">
                  {card.source}
                </p>
                <p className="text-[11px] text-[#64748b]">{card.sub}</p>
              </div>
            </div>
          );
        })}
      </section>

      {/* Charts Row */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Movies & User Growth Chart */}
        <div className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-[#f8fafc]">
                Movies Growth Chart
              </h3>
              <p className="text-[11px] text-[#94a3b8]">
                Catalog additions & new user registrations (Demo Baseline + Live)
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-[#94a3b8]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#14b8a6]" />
                Users
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#f5b915]" />
                Movies
              </span>
            </div>
          </div>

          <div className="h-44 flex items-end gap-2 pt-2">
            {data.growthChart.map((point) => {
              const userHeight = Math.max(8, Math.round((point.newUsers / maxGrowth) * 120));
              const movieHeight = Math.max(6, Math.round(((point.newMovies * 4) / maxGrowth) * 120));
              return (
                <div key={point.label} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                  <div className="w-full flex items-end justify-center gap-1 h-32">
                    <div
                      title={`${point.newUsers} new users`}
                      style={{ height: `${userHeight}px` }}
                      className="w-3 rounded-t bg-[#14b8a6]/85 transition-all"
                    />
                    <div
                      title={`${point.newMovies} new movies`}
                      style={{ height: `${movieHeight}px` }}
                      className="w-3 rounded-t bg-[#f5b915]/85 transition-all"
                    />
                  </div>
                  <span className="text-[11px] text-[#94a3b8] tabular-nums">{point.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Monthly Views Chart */}
        <div className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-[#f8fafc]">
                Monthly Views Chart
              </h3>
              <p className="text-[11px] text-[#94a3b8]">
                Daily stream playback volume across recent period
              </p>
            </div>
            <span className="text-xs font-semibold text-[#14b8a6] tabular-nums">
              Peak {maxViews.toLocaleString()} views
            </span>
          </div>

          <div className="h-44 flex flex-col justify-between">
            <svg viewBox="0 0 420 130" className="w-full h-36 overflow-visible" aria-label="Monthly views trend chart">
              <defs>
                <linearGradient id="viewsAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#14b8a6" stopOpacity="0" />
                </linearGradient>
              </defs>
              {(() => {
                const pts = data.growthChart;
                if (pts.length === 0) return null;
                const coords = pts.map((p, idx) => {
                  const x = pts.length === 1 ? 210 : (idx / (pts.length - 1)) * 400 + 10;
                  const y = 115 - (p.views / maxViews) * 95;
                  return { x, y, label: p.label, views: p.views };
                });
                const linePath = coords
                  .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
                  .join(' ');
                const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} 120 L ${coords[0].x.toFixed(1)} 120 Z`;
                return (
                  <>
                    <path d={areaPath} fill="url(#viewsAreaGrad)" />
                    <path d={linePath} fill="none" stroke="#14b8a6" strokeWidth="2.5" strokeLinecap="round" />
                    {coords.map((c) => (
                      <g key={c.label}>
                        <circle cx={c.x} cy={c.y} r="4" fill="#0e131f" stroke="#f5b915" strokeWidth="2" />
                      </g>
                    ))}
                  </>
                );
              })()}
            </svg>
            <div className="flex items-center justify-between px-1">
              {data.growthChart.map((p) => (
                <span key={p.label} className="text-[11px] text-[#94a3b8] tabular-nums">
                  {p.label}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Bottom 3-Column Operational Feed */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Popular Movies Ranking */}
        <div className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[#f8fafc]">
              Popular Movies Ranking
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('movies')}
              className="text-xs font-semibold text-[#14b8a6] hover:underline cursor-pointer"
            >
              View all
            </button>
          </div>

          <div className="divide-y divide-white/5">
            {data.popularMovies.map((movie, idx) => {
              const safePoster = sanitizeSafeImageSrc(movie.posterUrl);
              return (
                <div key={movie.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center gap-3">
                  <span className="w-5 text-xs font-bold text-[#f5b915] tabular-nums">
                    #{idx + 1}
                  </span>
                  {safePoster ? (
                    <img
                      src={safePoster}
                      alt=""
                      className="w-8 h-11 rounded object-cover bg-[#0e131f] shrink-0"
                    />
                  ) : (
                    <div className="w-8 h-11 rounded bg-[#0e131f] border border-white/10 flex items-center justify-center shrink-0">
                      <Film className="w-3.5 h-3.5 text-[#64748b]" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-[#f8fafc] truncate">{movie.title}</p>
                    <p className="text-[11px] text-[#94a3b8] tabular-nums">
                      {movie.releaseYear} · {movie.quality}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[#cbd5e1] tabular-nums shrink-0">
                    {movie.viewsCount.toLocaleString()}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Recent Admin Activity */}
        <div className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[#f8fafc]">
              Recent Admin Activity
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('admins')}
              className="text-xs font-semibold text-[#14b8a6] hover:underline cursor-pointer"
            >
              Audit log
            </button>
          </div>

          {data.recentAdminActivity.length === 0 ? (
            <p className="text-xs text-[#94a3b8] py-4">No administrator actions logged yet.</p>
          ) : (
            <div className="divide-y divide-white/5">
              {data.recentAdminActivity.map((log) => (
                <div key={log.id} className="py-2.5 first:pt-0 last:pb-0 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#f8fafc] truncate">
                      {log.action}
                    </span>
                    <span className="text-[11px] text-[#64748b] tabular-nums shrink-0">
                      {log.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#94a3b8] truncate">
                    {log.actorName} ({log.actorRole.replace('_', ' ')})
                    {log.details ? ` · ${log.details}` : ''}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent User Activity */}
        <div className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[#f8fafc]">
              Recent User Activity
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('watch-history')}
              className="text-xs font-semibold text-[#14b8a6] hover:underline cursor-pointer"
            >
              Watch log
            </button>
          </div>

          <div className="divide-y divide-white/5">
            {data.recentUserActivity.map((item) => (
              <div key={item.id} className="py-2.5 first:pt-0 last:pb-0 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#f8fafc] truncate">
                    {item.viewerLabel} · {item.movieTitle}
                  </span>
                  <span
                    className={`text-[10px] font-semibold shrink-0 ${
                      item.isDemo ? 'text-[#94a3b8]' : 'text-[#14b8a6]'
                    }`}
                  >
                    {item.isDemo ? 'Demo' : 'Live'}
                  </span>
                </div>
                <p className="text-[11px] text-[#94a3b8] tabular-nums">
                  {item.durationMinutes}m watched ({item.progressPercent}%) · {item.deviceType}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
