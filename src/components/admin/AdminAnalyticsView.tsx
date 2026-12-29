import React, { useEffect, useState } from 'react';
import { Monitor, Smartphone, Tablet, Tv, Users } from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import { AnalyticsData } from '../../types/admin';
import { formatWatchHours, sanitizeSafeImageSrc } from '../../utils/adminLogic';

export const AdminAnalyticsView: React.FC = () => {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminApi
      .getAnalytics()
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load analytics.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-[#131a29] border border-white/10 animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-[#131a29] border border-white/10 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div role="alert" className="rounded-xl bg-[#131a29] border border-red-500/30 p-6 text-xs text-red-300">
        {error || 'Analytics unavailable.'}
      </div>
    );
  }

  const maxCatViews = Math.max(1, ...data.popularCategories.map((c) => c.views));
  const totalDeviceSessions = Math.max(
    1,
    data.deviceStats.reduce((acc, cur) => acc + cur.sessions, 0)
  );

  const deviceIcon = (device: string) => {
    if (device === 'Mobile') return Smartphone;
    if (device === 'Tablet') return Tablet;
    if (device === 'Smart TV') return Tv;
    return Monitor;
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-lg font-bold text-[#f8fafc]">Analytics & Audience Insights</h2>
        <p className="text-xs text-[#94a3b8]">
          Daily, weekly, and monthly playback traffic with live event increments separated transparently.
        </p>
      </div>

      {/* Period Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-[#131a29] border border-white/10 p-4 space-y-1">
          <p className="text-xs text-[#94a3b8]">Daily Views</p>
          <p className="font-display text-2xl font-bold text-[#f8fafc] tabular-nums">
            {data.summary.dailyViews.toLocaleString()}
          </p>
          <p className="text-[11px] text-[#14b8a6] tabular-nums">
            Includes {data.summary.liveViews} live playback events
          </p>
        </div>

        <div className="rounded-xl bg-[#131a29] border border-white/10 p-4 space-y-1">
          <p className="text-xs text-[#94a3b8]">Weekly Views</p>
          <p className="font-display text-2xl font-bold text-[#f8fafc] tabular-nums">
            {data.summary.weeklyViews.toLocaleString()}
          </p>
          <p className="text-[11px] text-[#64748b]">Demo baseline + live increment</p>
        </div>

        <div className="rounded-xl bg-[#131a29] border border-white/10 p-4 space-y-1">
          <p className="text-xs text-[#94a3b8]">Monthly Views</p>
          <p className="font-display text-2xl font-bold text-[#f8fafc] tabular-nums">
            {data.summary.monthlyViews.toLocaleString()}
          </p>
          <p className="text-[11px] text-[#f5b915] tabular-nums">
            {formatWatchHours(data.summary.liveWatchMinutes)} live stream time
          </p>
        </div>

        <div className="rounded-xl bg-[#131a29] border border-white/10 p-4 space-y-1">
          <p className="text-xs text-[#94a3b8]">Active Users</p>
          <p className="font-display text-2xl font-bold text-[#16a34a] tabular-nums">
            {data.userSummary.activeUsers} / {data.userSummary.totalUsers}
          </p>
          <p className="text-[11px] text-[#64748b] tabular-nums">
            {data.userSummary.blockedUsers} blocked account(s)
          </p>
        </div>
      </div>

      {/* Popular Categories & Device Statistics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
          <h3 className="font-display text-sm font-bold text-[#f8fafc]">Popular Categories</h3>
          <div className="space-y-3">
            {data.popularCategories.map((cat) => {
              const pct = Math.max(6, Math.round((cat.views / maxCatViews) * 100));
              return (
                <div key={cat.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#cbd5e1]">{cat.name}</span>
                    <span className="text-[#94a3b8] tabular-nums">{cat.views.toLocaleString()} views</span>
                  </div>
                  <div className="h-2 rounded-full bg-[#0e131f] overflow-hidden">
                    <div
                      style={{ width: `${pct}%` }}
                      className="h-full rounded-full bg-[#14b8a6]"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[#f8fafc]">Device Statistics</h3>
            <Users className="w-4 h-4 text-[#14b8a6]" aria-hidden="true" />
          </div>

          <div className="space-y-3">
            {data.deviceStats.map((stat) => {
              const Icon = deviceIcon(stat.device);
              const pct = Math.round((stat.sessions / totalDeviceSessions) * 100);
              return (
                <div
                  key={stat.device}
                  className="rounded-lg bg-[#0e131f] border border-white/5 px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    <Icon className="w-4 h-4 text-[#f5b915]" aria-hidden="true" />
                    <span className="text-xs font-semibold text-[#f8fafc]">{stat.device}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-xs font-bold text-[#14b8a6] tabular-nums">{pct}%</span>
                    <span className="text-[11px] text-[#64748b] ml-2 tabular-nums">
                      ({stat.sessions} sessions)
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Most Watched Movies Table */}
      <div className="rounded-xl bg-[#131a29] border border-white/10 overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10">
          <h3 className="font-display text-sm font-bold text-[#f8fafc]">Most Watched Movies</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-[#94a3b8] bg-[#0e131f]/60">
                <th className="py-3 px-4">Movie</th>
                <th className="py-3 px-4">Year</th>
                <th className="py-3 px-4 text-right">Total Views</th>
                <th className="py-3 px-4 text-right">Watch Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {data.mostWatched.map((m) => (
                <tr key={m.id} className="hover:bg-white/[0.02]">
                  <td className="py-2.5 px-4">
                    <div className="flex items-center gap-2.5">
                      {sanitizeSafeImageSrc(m.posterUrl) ? (
                        <img
                          src={sanitizeSafeImageSrc(m.posterUrl)}
                          alt=""
                          className="w-7 h-10 rounded object-cover bg-[#0e131f] shrink-0"
                        />
                      ) : (
                        <div className="w-7 h-10 rounded bg-[#0e131f] border border-white/10 shrink-0" />
                      )}
                      <span className="font-semibold text-[#f8fafc]">{m.title}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-[#94a3b8] tabular-nums">{m.releaseYear}</td>
                  <td className="py-2.5 px-4 text-right font-semibold text-[#f8fafc] tabular-nums">
                    {m.viewsCount.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right text-[#14b8a6] tabular-nums">
                    {formatWatchHours(m.watchTimeMinutes)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
