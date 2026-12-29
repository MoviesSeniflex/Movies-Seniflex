import type { AdItem, AdPlacementKey, AdsGlobalConfig, SiteSettings } from '../types/admin';

export const AD_PLACEMENT_OPTIONS: Array<{
  key: AdPlacementKey;
  label: string;
  description: string;
  kind: 'click' | 'banner';
}> = [
  {
    key: 'anywhere',
    label: 'Anywhere on Website',
    description: 'Any click anywhere on the public site triggers ads one by one',
    kind: 'click',
  },
  {
    key: 'home',
    label: 'Homepage',
    description: 'Clicks on the homepage sections and background',
    kind: 'click',
  },
  {
    key: 'movie_card',
    label: 'Movie Cards',
    description: 'Clicking any movie poster card',
    kind: 'click',
  },
  {
    key: 'watch_page',
    label: 'Watch / Movie Details Page',
    description: 'Clicks on the watch or movie details page',
    kind: 'click',
  },
  {
    key: 'download_button',
    label: 'Download Button & Links',
    description: 'Clicking the Download button or download options',
    kind: 'click',
  },
  {
    key: 'category_nav',
    label: 'Category Filter Pills',
    description: 'Clicking top category buttons',
    kind: 'click',
  },
  {
    key: 'search',
    label: 'Search Bar & Icon',
    description: 'Clicking the search bar or search button',
    kind: 'click',
  },
  {
    key: 'actor_page',
    label: 'Actor Profile Pages',
    description: 'Clicks on actor showcases or profile pages',
    kind: 'click',
  },
  {
    key: 'banner_home',
    label: 'Homepage Inline Banner',
    description: 'Show image/HTML banner ads between homepage rows',
    kind: 'banner',
  },
  {
    key: 'banner_watch',
    label: 'Watch Page Inline Banner',
    description: 'Show image/HTML banner ads below movie details',
    kind: 'banner',
  },
];

const VALID_PLACEMENT_SET = new Set<string>(AD_PLACEMENT_OPTIONS.map((p) => p.key));

export function sanitizeAdUrl(raw: string | undefined | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/api/uploads/') || trimmed.startsWith('/assets/')) {
    return trimmed.slice(0, 1000);
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 1000);
    }
    return '';
  } catch {
    return '';
  }
}

export function extractAdHostLabel(rawUrl: string): string {
  const safe = sanitizeAdUrl(rawUrl);
  if (!safe) return '';
  if (safe.startsWith('/')) return 'Internal';
  try {
    return new URL(safe).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

export function getDirectAdRedirectUrl(ad: Pick<AdItem, 'adType' | 'targetUrl'>): string {
  if (ad.adType === 'link' || ad.adType === 'image') {
    return sanitizeAdUrl(ad.targetUrl);
  }
  return '';
}

export function parsePlacementList(raw: unknown): AdPlacementKey[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map((item) => String(item || '').trim())
          .filter((item): item is AdPlacementKey => VALID_PLACEMENT_SET.has(item))
      )
    );
  }
  if (typeof raw === 'string') {
    return Array.from(
      new Set(
        raw
          .split(',')
          .map((item) => item.trim())
          .filter((item): item is AdPlacementKey => VALID_PLACEMENT_SET.has(item))
      )
    );
  }
  return [];
}

export function parseAdsGlobalConfig(settings: Partial<SiteSettings>): AdsGlobalConfig {
  const enabled = String(settings.ads_enabled || 'false').toLowerCase() === 'true';
  const rawInterval = Number(settings.ads_interval_seconds);
  const intervalSeconds = Number.isFinite(rawInterval)
    ? Math.max(0, Math.min(3600, Math.round(rawInterval)))
    : 15;
  const rawDelay = Number(settings.ads_initial_delay_seconds);
  const initialDelaySeconds = Number.isFinite(rawDelay)
    ? Math.max(0, Math.min(600, Math.round(rawDelay)))
    : 0;
  const rawMax = Number(settings.ads_max_per_session);
  const maxPerSession = Number.isFinite(rawMax)
    ? Math.max(0, Math.min(200, Math.round(rawMax)))
    : 0;
  const placements = parsePlacementList(settings.ads_placements ?? 'anywhere');

  return {
    enabled,
    intervalSeconds,
    initialDelaySeconds,
    maxPerSession,
    placements: placements.length > 0 ? placements : ['anywhere'],
  };
}

export function serializeAdsGlobalConfig(config: AdsGlobalConfig): Pick<
  SiteSettings,
  | 'ads_enabled'
  | 'ads_interval_seconds'
  | 'ads_initial_delay_seconds'
  | 'ads_max_per_session'
  | 'ads_placements'
> {
  return {
    ads_enabled: config.enabled ? 'true' : 'false',
    ads_interval_seconds: String(Math.max(0, Math.min(3600, Math.round(config.intervalSeconds || 0)))),
    ads_initial_delay_seconds: String(Math.max(0, Math.min(600, Math.round(config.initialDelaySeconds || 0)))),
    ads_max_per_session: String(Math.max(0, Math.min(200, Math.round(config.maxPerSession || 0)))),
    ads_placements: config.placements.join(','),
  };
}

export function getSortedActiveAds(ads: AdItem[]): AdItem[] {
  return [...ads]
    .filter((ad) => ad.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));
}

export function matchesClickPlacement(
  globalPlacements: AdPlacementKey[],
  ad: AdItem,
  clickedZones: AdPlacementKey[]
): boolean {
  const effective = ad.placements.length > 0 ? ad.placements : globalPlacements;
  const clickOnly: AdPlacementKey[] = effective.filter(
    (p) => p !== 'banner_home' && p !== 'banner_watch'
  );
  if (clickOnly.length === 0) return false;
  if (clickOnly.includes('anywhere')) return true;
  return clickedZones.some((zone) => clickOnly.includes(zone));
}

export function getMatchingBannerAds(
  ads: AdItem[],
  config: AdsGlobalConfig,
  slot: 'banner_home' | 'banner_watch'
): AdItem[] {
  if (!config.enabled) return [];
  const globalAllowsSlot = config.placements.includes(slot) || config.placements.includes('anywhere');
  return getSortedActiveAds(ads).filter((ad) => {
    if (ad.adType !== 'image' && ad.adType !== 'embed') return false;
    if (ad.placements.length > 0) {
      return ad.placements.includes(slot);
    }
    return globalAllowsSlot && ad.placements.length === 0;
  });
}

export interface AdTriggerState {
  sessionStartMs: number;
  lastShownAtMs: number;
  shownCount: number;
  nextIndex: number;
}

export function canTriggerClickAdNow(
  config: AdsGlobalConfig,
  state: AdTriggerState,
  nowMs: number
): boolean {
  if (!config.enabled) return false;
  if (config.maxPerSession > 0 && state.shownCount >= config.maxPerSession) return false;
  if (config.initialDelaySeconds > 0 && nowMs - state.sessionStartMs < config.initialDelaySeconds * 1000) {
    return false;
  }
  if (state.lastShownAtMs > 0 && config.intervalSeconds > 0) {
    if (nowMs - state.lastShownAtMs < config.intervalSeconds * 1000) {
      return false;
    }
  }
  return true;
}

export function pickNextSequentialAd(
  ads: AdItem[],
  config: AdsGlobalConfig,
  clickedZones: AdPlacementKey[],
  startIndex: number
): { ad: AdItem; nextIndex: number; displayPosition: number; totalEligible: number } | null {
  const active = getSortedActiveAds(ads);
  const eligible = active.filter((ad) =>
    matchesClickPlacement(config.placements, ad, clickedZones)
  );
  if (eligible.length === 0) return null;

  const safeIdx = ((Math.floor(startIndex) % eligible.length) + eligible.length) % eligible.length;
  const ad = eligible[safeIdx];
  const nextIndex = (safeIdx + 1) % eligible.length;
  return {
    ad,
    nextIndex,
    displayPosition: safeIdx + 1,
    totalEligible: eligible.length,
  };
}

export function buildSandboxedAdSrcDoc(htmlCode: string): string {
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: transparent;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100%;
      width: 100%;
      font-family: system-ui, -apple-system, sans-serif;
      color: #f8fafc;
      overflow: hidden;
    }
    img, iframe, video { max-width: 100%; height: auto; }
  </style>
</head>
<body>${htmlCode}</body>
</html>`;
}
