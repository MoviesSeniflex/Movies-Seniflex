import React, { useMemo } from 'react';
import { BarChart3, GitBranch, MousePointerClick, RefreshCw, Users, Link2, Trophy } from 'lucide-react';
import type { AdsAnalyticsResponse } from '../../types/admin';
import { extractAdHostLabel } from '../../utils/adsLogic';

interface AdminAdsAnalyticsPanelProps {
  analytics: AdsAnalyticsResponse | null;
  loading: boolean;
  days: number;
  hideBots: boolean;
  onDaysChange: (days: number) => void;
  onToggleHideBots: () => void;
  onRefresh: () => void;
}

const PLACEMENT_LABELS: Record<string, string> = {
  anywhere: 'Anywhere Click',
  home: 'Home Page',
  movie_card: 'Movie Card',
  watch_page: 'Watch Page',
  download_button: 'Download Btn',
  category_nav: 'Category Nav',
  search: 'Search Bar',
  actor_page: 'Actor Page',
  banner_home: 'Home Banner',
  banner_watch: 'Watch Banner',
};

function formatPlacement(key: string): string {
  return PLACEMENT_LABELS[key] || key.replace(/_/g, ' ');
}

const BAR_COLORS = [
  'bg-[#14b8a6]',
  'bg-[#f5b915]',
  'bg-sky-400',
  'bg-indigo-400',
  'bg-emerald-400',
  'bg-rose-400',
];

const SVG_STROKE_COLORS = [
  '#14b8a6',
  '#f5b915',
  '#38bdf8',
  '#818cf8',
  '#34d399',
  '#fb7185',
];

export const AdminAdsAnalyticsPanel: React.FC<AdminAdsAnalyticsPanelProps> = ({
  analytics,
  loading,
  days,
  hideBots,
  onDaysChange,
  onToggleHideBots,
  onRefresh,
}) => {
  const byAd = analytics?.byAd || [];
  const totalClicks = analytics?.totalClicks || 0;
  const maxAdClicks = Math.max(1, ...byAd.map((a) => a.clicks));
  const dailySeries = analytics?.dailySeries || [];
  const maxDaily = Math.max(1, ...dailySeries.map((d) => d.clicks));

  // Build crisp 3-stage SVG Flowchart layout (Placements -> Ad Links -> Destinations)
  const flowchart = useMemo(() => {
    const flows = (analytics?.flows || []).slice(0, 12);
    const placementsMap = new Map<string, number>();
    const adsMap = new Map<string, { label: string; clicks: number; targetUrl: string }>();
    const targetsMap = new Map<string, number>();

    if (flows.length > 0) {
      for (const f of flows) {
        placementsMap.set(f.placement, (placementsMap.get(f.placement) || 0) + f.clicks);
        const existingAd = adsMap.get(f.adId);
        adsMap.set(f.adId, {
          label: f.adTitle || 'Ad Link',
          clicks: (existingAd?.clicks || 0) + f.clicks,
          targetUrl: f.targetUrl || existingAd?.targetUrl || '',
        });
        const host = extractAdHostLabel(f.targetUrl) || 'Direct / Embed';
        targetsMap.set(host, (targetsMap.get(host) || 0) + f.clicks);
      }
    } else {
      // Still show saved ad links cleanly with 0 visits so the flowchart is always informative
      byAd.slice(0, 6).forEach((ad) => {
        adsMap.set(ad.adId, {
          label: ad.title,
          clicks: ad.clicks,
          targetUrl: ad.targetUrl,
        });
        const host = extractAdHostLabel(ad.targetUrl) || 'Direct / Embed';
        targetsMap.set(host, (targetsMap.get(host) || 0) + ad.clicks);
      });
      if (byAd.length > 0) {
        placementsMap.set('anywhere', totalClicks);
      }
    }

    const placements = Array.from(placementsMap.entries())
      .map(([key, clicks]) => ({ id: key, label: formatPlacement(key), clicks }))
      .slice(0, 6);
    const adNodes = Array.from(adsMap.entries())
      .map(([id, info]) => ({ id, ...info }))
      .slice(0, 6);
    const targets = Array.from(targetsMap.entries())
      .map(([host, clicks]) => ({ id: host, label: host, clicks }))
      .slice(0, 6);

    const rowCount = Math.max(2, placements.length, adNodes.length, targets.length);
    const height = Math.max(200, rowCount * 52 + 44);
    const width = 820;
    const nodeW = 195;
    const nodeH = 38;
    const colX = [24, 312, 600];

    const yFor = (idx: number, total: number) => {
      const usable = height - 48;
      const step = usable / Math.max(1, total);
      return 34 + step * idx + (step - nodeH) / 2;
    };

    const pCoords = new Map(placements.map((p, i) => [p.id, { x: colX[0], y: yFor(i, placements.length), ...p }]));
    const aCoords = new Map(adNodes.map((a, i) => [a.id, { x: colX[1], y: yFor(i, adNodes.length), ...a }]));
    const tCoords = new Map(targets.map((t, i) => [t.id, { x: colX[2], y: yFor(i, targets.length), ...t }]));

    const leftEdges: Array<{ d: string; clicks: number; color: string; label: string }> = [];
    const rightEdges: Array<{ d: string; clicks: number; color: string; label: string }> = [];

    if (flows.length > 0) {
      flows.forEach((f, idx) => {
        const src = pCoords.get(f.placement);
        const mid = aCoords.get(f.adId);
        const host = extractAdHostLabel(f.targetUrl) || 'Direct / Embed';
        const dst = tCoords.get(host);
        const color = SVG_STROKE_COLORS[idx % SVG_STROKE_COLORS.length];
        if (src && mid) {
          const x1 = src.x + nodeW;
          const y1 = src.y + nodeH / 2;
          const x2 = mid.x;
          const y2 = mid.y + nodeH / 2;
          const cx = (x1 + x2) / 2;
          leftEdges.push({
            d: `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`,
            clicks: f.clicks,
            color,
            label: `${src.label} → ${mid.label}: ${f.clicks} visits`,
          });
        }
        if (mid && dst) {
          const x1 = mid.x + nodeW;
          const y1 = mid.y + nodeH / 2;
          const x2 = dst.x;
          const y2 = dst.y + nodeH / 2;
          const cx = (x1 + x2) / 2;
          rightEdges.push({
            d: `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`,
            clicks: f.clicks,
            color,
            label: `${mid.label} → ${dst.label}: ${f.clicks} visits`,
          });
        }
      });
    } else {
      const firstP = Array.from(pCoords.values())[0];
      Array.from(aCoords.values()).forEach((mid, idx) => {
        const color = SVG_STROKE_COLORS[idx % SVG_STROKE_COLORS.length];
        if (firstP) {
          const x1 = firstP.x + nodeW;
          const y1 = firstP.y + nodeH / 2;
          const x2 = mid.x;
          const y2 = mid.y + nodeH / 2;
          const cx = (x1 + x2) / 2;
          leftEdges.push({
            d: `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`,
            clicks: 0,
            color,
            label: `${firstP.label} → ${mid.label}: 0 visits`,
          });
        }
        const host = extractAdHostLabel(mid.targetUrl) || 'Direct / Embed';
        const dst = tCoords.get(host);
        if (dst) {
          const x1 = mid.x + nodeW;
          const y1 = mid.y + nodeH / 2;
          const x2 = dst.x;
          const y2 = dst.y + nodeH / 2;
          const cx = (x1 + x2) / 2;
          rightEdges.push({
            d: `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`,
            clicks: 0,
            color,
            label: `${mid.label} → ${dst.label}: 0 visits`,
          });
        }
      });
    }

    return {
      width,
      height,
      nodeW,
      nodeH,
      colX,
      placements: Array.from(pCoords.values()),
      adNodes: Array.from(aCoords.values()),
      targets: Array.from(tCoords.values()),
      leftEdges,
      rightEdges,
    };
  }, [analytics, byAd, totalClicks]);

  return (
    <section className="rounded-2xl bg-[#131a29] border border-white/10 p-4 sm:p-5 space-y-5">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#14b8a6]/15 border border-[#14b8a6]/30 flex items-center justify-center text-[#14b8a6]">
            <BarChart3 className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#f8fafc]">
              Link Visits Analytics &amp; Traffic Flowchart
            </h2>
            <p className="text-[11px] text-[#94a3b8]">
              Compare visits across multiple ad links and trace which placement sends traffic to each destination URL
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-[#0e131f] p-0.5 rounded-lg border border-white/10 text-[11px]">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onDaysChange(d)}
                className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  days === d ? 'bg-[#14b8a6] text-[#0e131f]' : 'text-[#94a3b8] hover:text-[#f8fafc]'
                }`}
              >
                {d}d
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onToggleHideBots}
            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
              hideBots
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                : 'bg-purple-500/15 border-purple-500/30 text-purple-300'
            }`}
          >
            {hideBots ? 'Bots Hidden' : 'Bots Shown'}
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[#cbd5e1] cursor-pointer"
            title="Refresh ad analytics"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 4 Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[#0e131f] border border-white/10 p-3.5 flex items-center gap-3">
          <MousePointerClick className="w-5 h-5 text-[#14b8a6] shrink-0" />
          <div className="min-w-0">
            <p className="text-[11px] text-[#94a3b8]">Total Link Visits</p>
            <p className="text-xl font-bold text-[#f8fafc] tabular-nums">{totalClicks}</p>
          </div>
        </div>
        <div className="rounded-xl bg-[#0e131f] border border-white/10 p-3.5 flex items-center gap-3">
          <Users className="w-5 h-5 text-sky-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-[11px] text-[#94a3b8]">Unique Visitors</p>
            <p className="text-xl font-bold text-sky-400 tabular-nums">{analytics?.uniqueVisitors || 0}</p>
          </div>
        </div>
        <div className="rounded-xl bg-[#0e131f] border border-white/10 p-3.5 flex items-center gap-3">
          <Link2 className="w-5 h-5 text-[#f5b915] shrink-0" />
          <div className="min-w-0">
            <p className="text-[11px] text-[#94a3b8]">Active Ad Links</p>
            <p className="text-xl font-bold text-[#f5b915] tabular-nums">{analytics?.activeLinksCount || 0}</p>
          </div>
        </div>
        <div className="rounded-xl bg-[#0e131f] border border-white/10 p-3.5 flex items-center gap-3">
          <Trophy className="w-5 h-5 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-[11px] text-[#94a3b8]">Top Performing Link</p>
            <p className="text-sm font-bold text-emerald-300 truncate">
              {analytics?.topAd && analytics.topAd.clicks > 0
                ? `${analytics.topAd.title} (${analytics.topAd.clicks})`
                : 'No clicks yet'}
            </p>
          </div>
        </div>
      </div>

      {/* Bar Chart Comparison + 14-Day Trend */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-xl bg-[#0e131f] border border-white/10 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-[#f8fafc] uppercase tracking-wider">
              Visits Per Ad Link (Comparison Graph)
            </h3>
            <span className="text-[10.5px] text-[#94a3b8] tabular-nums">
              {byAd.length} tracked link{byAd.length === 1 ? '' : 's'}
            </span>
          </div>

          {byAd.length === 0 ? (
            <p className="text-xs text-[#64748b] py-8 text-center">
              Add one or more ad links below to start comparing link visits.
            </p>
          ) : (
            <div className="space-y-3">
              {byAd.map((ad, idx) => {
                const widthPct = totalClicks > 0 ? Math.max(ad.clicks > 0 ? 5 : 1, Math.round((ad.clicks / maxAdClicks) * 100)) : 2;
                const barClass = BAR_COLORS[idx % BAR_COLORS.length];
                return (
                  <div key={ad.adId} className="space-y-1">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="text-[10.5px] font-bold text-[#64748b] tabular-nums w-5">
                          #{idx + 1}
                        </span>
                        <span className="font-semibold text-[#f8fafc] truncate">{ad.title}</span>
                        {extractAdHostLabel(ad.targetUrl) && (
                          <span className="hidden sm:inline text-[10px] text-[#64748b] truncate max-w-[150px]">
                            ({extractAdHostLabel(ad.targetUrl)})
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        <span className="text-[10.5px] text-[#94a3b8]">{ad.uniqueVisitors} uniq</span>
                        <span className="font-bold text-[#f8fafc]">{ad.clicks}</span>
                        <span className="px-1.5 py-0.5 rounded bg-white/5 text-[10px] text-[#14b8a6] font-semibold">
                          {ad.sharePercent}%
                        </span>
                      </div>
                    </div>
                    <div className="h-2.5 rounded-full bg-white/[0.06] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${barClass}`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Daily Visits Mini Chart */}
        <div className="rounded-xl bg-[#0e131f] border border-white/10 p-4 flex flex-col justify-between gap-3">
          <h3 className="text-xs font-bold text-[#f8fafc] uppercase tracking-wider">
            Daily Click Trend
          </h3>
          {dailySeries.length === 0 ? (
            <p className="text-xs text-[#64748b] py-8 text-center">No data yet.</p>
          ) : (
            <div className="flex items-end gap-1 h-32 pt-4">
              {dailySeries.map((d) => {
                const hPct = d.clicks > 0 ? Math.max(10, Math.round((d.clicks / maxDaily) * 100)) : 4;
                return (
                  <div
                    key={d.label}
                    className="flex-1 flex flex-col items-center justify-end gap-1 h-full group"
                    title={`${d.label}: ${d.clicks} visits`}
                  >
                    <div
                      className={`w-full rounded-t transition-all ${
                        d.clicks > 0 ? 'bg-[#f5b915] group-hover:brightness-125' : 'bg-white/10'
                      }`}
                      style={{ height: `${hPct}%` }}
                    />
                    <span className="text-[8.5px] text-[#64748b] rotate-[-35deg] origin-top-left translate-y-1 tabular-nums">
                      {d.label.slice(3)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <p className="text-[10px] text-[#64748b] text-right tabular-nums">
            Last {dailySeries.length} days
          </p>
        </div>
      </div>

      {/* Visual Traffic Flowchart: Placement -> Ad Link -> Target Domain */}
      <div className="rounded-xl bg-[#0e131f] border border-white/10 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-[#f5b915]" aria-hidden="true" />
            <h3 className="text-xs font-bold text-[#f8fafc] uppercase tracking-wider">
              Click Flow Diagram (Placement → Ad Link → Destination)
            </h3>
          </div>
          <span className="text-[10.5px] text-[#94a3b8]">
            Line thickness reflects visit volume
          </span>
        </div>

        {flowchart.adNodes.length === 0 ? (
          <p className="text-xs text-[#64748b] py-8 text-center">
            Create an ad link to visualize the click flowchart.
          </p>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${flowchart.width} ${flowchart.height}`}
              className="w-full h-auto min-w-[660px]"
              role="img"
              aria-label="Ad link visit flowchart"
            >
              {/* Column Headers */}
              <text x={flowchart.colX[0] + flowchart.nodeW / 2} y={16} textAnchor="middle" fontSize="11" fontWeight="700" fill="#94a3b8">
                1. PLACEMENT ZONE
              </text>
              <text x={flowchart.colX[1] + flowchart.nodeW / 2} y={16} textAnchor="middle" fontSize="11" fontWeight="700" fill="#14b8a6">
                2. AD LINK (VISITS)
              </text>
              <text x={flowchart.colX[2] + flowchart.nodeW / 2} y={16} textAnchor="middle" fontSize="11" fontWeight="700" fill="#f5b915">
                3. TARGET URL
              </text>

              {/* Edges */}
              {[...flowchart.leftEdges, ...flowchart.rightEdges].map((edge, idx) => {
                const strokeW = edge.clicks > 0 ? Math.max(1.8, Math.min(7, 1.5 + (edge.clicks / maxAdClicks) * 5.5)) : 1.2;
                return (
                  <path
                    key={idx}
                    d={edge.d}
                    fill="none"
                    stroke={edge.color}
                    strokeWidth={strokeW}
                    strokeOpacity={edge.clicks > 0 ? 0.55 : 0.2}
                    strokeDasharray={edge.clicks > 0 ? undefined : '4 4'}
                  >
                    <title>{edge.label}</title>
                  </path>
                );
              })}

              {/* Column 1: Placements */}
              {flowchart.placements.map((node) => (
                <g key={`p-${node.id}`}>
                  <rect x={node.x} y={node.y} width={flowchart.nodeW} height={flowchart.nodeH} rx={8} fill="#162032" stroke="rgba(148,163,184,0.3)" />
                  <text x={node.x + 12} y={node.y + 23} fontSize="11" fontWeight="600" fill="#e2e8f0">
                    {node.label.slice(0, 18)}
                  </text>
                  <text x={node.x + flowchart.nodeW - 10} y={node.y + 23} textAnchor="end" fontSize="11" fontWeight="700" fill="#94a3b8">
                    {node.clicks}
                  </text>
                </g>
              ))}

              {/* Column 2: Ad Links */}
              {flowchart.adNodes.map((node, i) => (
                <g key={`a-${node.id}`}>
                  <rect
                    x={node.x}
                    y={node.y}
                    width={flowchart.nodeW}
                    height={flowchart.nodeH}
                    rx={8}
                    fill="#13262f"
                    stroke={SVG_STROKE_COLORS[i % SVG_STROKE_COLORS.length]}
                    strokeWidth="1.5"
                  />
                  <text x={node.x + 12} y={node.y + 23} fontSize="11" fontWeight="700" fill="#f8fafc">
                    {node.label.slice(0, 18)}
                  </text>
                  <text x={node.x + flowchart.nodeW - 10} y={node.y + 23} textAnchor="end" fontSize="11" fontWeight="700" fill="#14b8a6">
                    {node.clicks}
                  </text>
                </g>
              ))}

              {/* Column 3: Targets */}
              {flowchart.targets.map((node) => (
                <g key={`t-${node.id}`}>
                  <rect x={node.x} y={node.y} width={flowchart.nodeW} height={flowchart.nodeH} rx={8} fill="#231f16" stroke="rgba(245,185,21,0.45)" />
                  <text x={node.x + 12} y={node.y + 23} fontSize="11" fontWeight="600" fill="#fde68a">
                    {node.label.slice(0, 19)}
                  </text>
                  <text x={node.x + flowchart.nodeW - 10} y={node.y + 23} textAnchor="end" fontSize="11" fontWeight="700" fill="#f5b915">
                    {node.clicks}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        )}
      </div>
    </section>
  );
};
