const VISITOR_ID_KEY = 'seniflex_visitor_id';
const SESSION_ID_KEY = 'seniflex_session_id';
const REF_CODE_KEY = 'seniflex_active_ref';
const UTM_STORAGE_KEY = 'seniflex_active_utm';

interface NavigatorUADataLike {
  mobile?: boolean;
  platform?: string;
  getHighEntropyValues?: (hints: string[]) => Promise<{
    model?: string;
    platform?: string;
    platformVersion?: string;
    architecture?: string;
    fullVersionList?: Array<{ brand?: string; version?: string }>;
    mobile?: boolean;
  }>;
}

interface NetworkInformationLike {
  effectiveType?: string;
  type?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
}

interface UtmBag {
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmTerm: string;
  utmContent: string;
}

let activeVisitorId = '';
let activeSessionId = '';
let heartbeatTimer: number | null = null;
let started = false;
let lastVisibleTickMs = 0;
let accumulatedVisibleMs = 0;
let lastSearchLogged = '';

function readStorage(storage: Storage, key: string): string {
  try {
    return storage.getItem(key) || '';
  } catch {
    return '';
  }
}

function writeStorage(storage: Storage, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore storage quota/privacy mode restrictions
  }
}

export function getTrackedIds(): { visitorId: string; sessionId: string } {
  if (!activeVisitorId && typeof window !== 'undefined') {
    activeVisitorId = readStorage(window.localStorage, VISITOR_ID_KEY);
  }
  if (!activeSessionId && typeof window !== 'undefined') {
    activeSessionId = readStorage(window.sessionStorage, SESSION_ID_KEY);
  }
  return { visitorId: activeVisitorId, sessionId: activeSessionId };
}

function extractReferralCode(): string {
  if (typeof window === 'undefined') return '';
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = (params.get('ref') || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    if (fromUrl) {
      writeStorage(window.sessionStorage, REF_CODE_KEY, fromUrl);
      return fromUrl;
    }
    return readStorage(window.sessionStorage, REF_CODE_KEY);
  } catch {
    return '';
  }
}

function extractAndPersistUtm(): UtmBag {
  const empty: UtmBag = {
    utmSource: '',
    utmMedium: '',
    utmCampaign: '',
    utmTerm: '',
    utmContent: '',
  };
  if (typeof window === 'undefined') return empty;
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl: UtmBag = {
      utmSource: (params.get('utm_source') || '').trim().slice(0, 120),
      utmMedium: (params.get('utm_medium') || '').trim().slice(0, 120),
      utmCampaign: (params.get('utm_campaign') || '').trim().slice(0, 120),
      utmTerm: (params.get('utm_term') || '').trim().slice(0, 120),
      utmContent: (params.get('utm_content') || '').trim().slice(0, 120),
    };
    const hasAny = Object.values(fromUrl).some(Boolean);
    if (hasAny) {
      writeStorage(window.sessionStorage, UTM_STORAGE_KEY, JSON.stringify(fromUrl));
      return fromUrl;
    }
    const stored = readStorage(window.sessionStorage, UTM_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as Partial<UtmBag>;
      return {
        utmSource: String(parsed.utmSource || ''),
        utmMedium: String(parsed.utmMedium || ''),
        utmCampaign: String(parsed.utmCampaign || ''),
        utmTerm: String(parsed.utmTerm || ''),
        utmContent: String(parsed.utmContent || ''),
      };
    }
    return empty;
  } catch {
    return empty;
  }
}

function flushActiveDeltaSeconds(): number {
  const now = Date.now();
  if (typeof document !== 'undefined' && document.visibilityState === 'visible' && lastVisibleTickMs > 0) {
    const elapsed = Math.max(0, Math.min(60_000, now - lastVisibleTickMs));
    accumulatedVisibleMs += elapsed;
    lastVisibleTickMs = now;
  } else {
    lastVisibleTickMs = 0;
  }
  const seconds = Math.min(60, Math.floor(accumulatedVisibleMs / 1000));
  accumulatedVisibleMs = Math.max(0, accumulatedVisibleMs - seconds * 1000);
  return seconds;
}

async function gatherDeviceHints() {
  const screenResolution =
    typeof window !== 'undefined' && window.screen
      ? `${window.screen.width}x${window.screen.height}`
      : '';
  const viewport =
    typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '';

  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & {
          userAgentData?: NavigatorUADataLike;
          connection?: NetworkInformationLike;
          deviceMemory?: number;
        })
      : null;

  let deviceModel = '';
  let platform = nav?.userAgentData?.platform || '';
  let platformVersion = '';
  let architecture = '';
  let fullVersionList: Array<{ brand?: string; version?: string }> = [];
  let isMobile: boolean | undefined = nav?.userAgentData?.mobile;

  if (nav?.userAgentData?.getHighEntropyValues) {
    try {
      const high = await nav.userAgentData.getHighEntropyValues([
        'model',
        'platform',
        'platformVersion',
        'architecture',
        'fullVersionList',
        'mobile',
      ]);
      deviceModel = high.model || '';
      platform = high.platform || platform;
      platformVersion = high.platformVersion || '';
      architecture = high.architecture || '';
      if (Array.isArray(high.fullVersionList)) {
        fullVersionList = high.fullVersionList.slice(0, 8);
      }
      if (typeof high.mobile === 'boolean') isMobile = high.mobile;
    } catch {
      // High-entropy hints may be declined by browser privacy settings
    }
  }

  let timezone = '';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    timezone = '';
  }

  const language = nav?.language || '';
  const cpuCores =
    typeof nav?.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : undefined;
  const deviceMemory =
    typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : undefined;
  const touchPoints =
    typeof nav?.maxTouchPoints === 'number' ? nav.maxTouchPoints : undefined;

  const conn = nav?.connection;
  const connectionType = conn
    ? [conn.type, conn.effectiveType].filter(Boolean).join(' ')
    : '';
  const downlink = typeof conn?.downlink === 'number' ? conn.downlink : undefined;
  const rtt = typeof conn?.rtt === 'number' ? conn.rtt : undefined;
  const saveData = Boolean(conn?.saveData);

  return {
    deviceModel,
    platform,
    platformVersion,
    architecture,
    fullVersionList,
    isMobile,
    screenResolution,
    viewport,
    language,
    timezone,
    cpuCores,
    deviceMemory,
    touchPoints,
    connectionType,
    downlink,
    rtt,
    saveData,
    networkInfo: connectionType,
  };
}

function sendBeaconOrFetch(url: string, data: Record<string, unknown>): void {
  const payload = JSON.stringify(data);
  try {
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      const blob = new Blob([payload], { type: 'application/json' });
      if (navigator.sendBeacon(url, blob)) return;
    }
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: payload,
    }).catch(() => {});
  } catch {
    // Non-blocking analytics must never break storefront UX
  }
}

export async function recordPageVisit(
  pagePath: string,
  pageTitle = '',
  isNewSession = false
): Promise<{ blocked?: boolean }> {
  if (typeof window === 'undefined') return {};
  const { visitorId, sessionId } = getTrackedIds();
  const hints = await gatherDeviceHints();
  const referralCode = isNewSession ? extractReferralCode() : '';
  const utm = extractAndPersistUtm();

  try {
    const resp = await fetch('/api/track/visit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorId,
        sessionId: isNewSession ? '' : sessionId,
        isNewSession,
        pagePath,
        landingPage: pagePath,
        pageTitle: pageTitle || document.title,
        referrer: document.referrer || '',
        referralCode,
        ...utm,
        ...hints,
      }),
    });

    if (resp.status === 403) {
      return { blocked: true };
    }
    if (!resp.ok) return {};
    const data = (await resp.json()) as { visitorId?: string; sessionId?: string };
    if (data.visitorId) {
      activeVisitorId = data.visitorId;
      writeStorage(window.localStorage, VISITOR_ID_KEY, data.visitorId);
    }
    if (data.sessionId) {
      activeSessionId = data.sessionId;
      writeStorage(window.sessionStorage, SESSION_ID_KEY, data.sessionId);
    }
    return {};
  } catch {
    return {};
  }
}

export function sendHeartbeat(useBeacon = false): void {
  const { visitorId, sessionId } = getTrackedIds();
  if (!visitorId || !sessionId) return;
  const isVisible = typeof document !== 'undefined' ? document.visibilityState === 'visible' : true;
  const activeDeltaSeconds = flushActiveDeltaSeconds();
  const payload = { visitorId, sessionId, isVisible, activeDeltaSeconds };
  if (useBeacon) {
    sendBeaconOrFetch('/api/track/heartbeat', payload);
    return;
  }
  fetch('/api/track/heartbeat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify(payload),
  }).catch(() => {});
}

export function trackSearchEvent(query: string): void {
  if (typeof window === 'undefined') return;
  const clean = query.trim();
  if (clean.length < 2 || clean.toLowerCase() === lastSearchLogged) return;
  const { visitorId, sessionId } = getTrackedIds();
  if (!visitorId) return;
  lastSearchLogged = clean.toLowerCase();
  sendBeaconOrFetch('/api/track/search', { visitorId, sessionId, query: clean });
}

export function trackWatchEvent(movieId: string, title = ''): void {
  if (typeof window === 'undefined' || !movieId) return;
  const { visitorId, sessionId } = getTrackedIds();
  if (!visitorId) return;
  sendBeaconOrFetch('/api/track/watch', { visitorId, sessionId, movieId, title });
}

export function trackAdClick(params: {
  adId: string;
  targetUrl?: string;
  placement?: string;
}): void {
  if (typeof window === 'undefined' || !params.adId) return;
  const { visitorId } = getTrackedIds();
  const w = window.innerWidth || 1280;
  const deviceType = w < 640 ? 'Mobile' : w < 1024 ? 'Tablet' : 'Desktop';
  sendBeaconOrFetch('/api/public/ads/click', {
    adId: params.adId,
    targetUrl: params.targetUrl || '',
    placement: params.placement || 'anywhere',
    visitorId,
    deviceType,
  });
}

export function reportCaptureEvent(method: string, pagePath?: string, details = ''): void {
  const { visitorId, sessionId } = getTrackedIds();
  if (!visitorId) return;
  sendBeaconOrFetch('/api/track/capture-event', {
    visitorId,
    sessionId,
    method,
    pagePath: pagePath || (typeof window !== 'undefined' ? window.location.pathname : '/'),
    details,
  });
}

export async function createTrackedShareLink(
  movieId: string,
  platform: string,
  targetPath: string
): Promise<string> {
  const fallbackUrl = typeof window !== 'undefined' ? window.location.href : targetPath;
  const { visitorId, sessionId } = getTrackedIds();
  try {
    const resp = await fetch('/api/track/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId, sessionId, movieId, platform, targetPath }),
    });
    if (!resp.ok) return fallbackUrl;
    const data = (await resp.json()) as { trackedPath?: string };
    if (data.trackedPath && typeof window !== 'undefined') {
      return `${window.location.origin}${data.trackedPath}`;
    }
    return fallbackUrl;
  } catch {
    return fallbackUrl;
  }
}

export function startVisitorTrackerLifecycle(onBlocked?: () => void): () => void {
  if (typeof window === 'undefined' || started) return () => {};
  started = true;
  lastVisibleTickMs = document.visibilityState === 'visible' ? Date.now() : 0;
  accumulatedVisibleMs = 0;

  const isFreshSession = !readStorage(window.sessionStorage, SESSION_ID_KEY);
  recordPageVisit(
    window.location.pathname + window.location.search,
    document.title,
    isFreshSession
  ).then((res) => {
    if (res.blocked) onBlocked?.();
  });

  // Active duration heartbeat every 25 seconds (only ticks while tab is visible)
  heartbeatTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      sendHeartbeat(false);
    }
  }, 25000);

  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      sendHeartbeat(true);
      lastVisibleTickMs = 0;
    } else {
      lastVisibleTickMs = Date.now();
      sendHeartbeat(false);
    }
  };

  const onPageHide = () => {
    const { visitorId, sessionId } = getTrackedIds();
    if (!visitorId || !sessionId) return;
    const activeDeltaSeconds = flushActiveDeltaSeconds();
    sendBeaconOrFetch('/api/track/session-end', {
      visitorId,
      sessionId,
      activeDeltaSeconds,
    });
  };

  // Privacy-respecting browser-supported event listeners (NEVER secretly captures screen)
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'PrintScreen') {
      reportCaptureEvent('printscreen_key', window.location.pathname, 'PrintScreen key pressed');
    }
  };

  const onCopy = () => {
    const selection = window.getSelection()?.toString() || '';
    if (selection.length > 10) {
      reportCaptureEvent('clipboard_copy', window.location.pathname, 'Copied page text');
    }
  };

  let origGetDisplayMedia: MediaDevices['getDisplayMedia'] | null = null;
  if (navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function') {
    origGetDisplayMedia = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getDisplayMedia = async (constraints) => {
      reportCaptureEvent(
        'display_media_api',
        window.location.pathname,
        'Browser screen share requested'
      );
      return origGetDisplayMedia!(constraints);
    };
  }

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('keydown', onKeyDown);
  document.addEventListener('copy', onCopy);

  return () => {
    started = false;
    if (heartbeatTimer !== null) {
      window.clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('copy', onCopy);
    if (origGetDisplayMedia && navigator.mediaDevices) {
      navigator.mediaDevices.getDisplayMedia = origGetDisplayMedia;
    }
  };
}

export function buildVerifiedDownloadUrl(
  movieId: string,
  videoId: string,
  sourcePage = '/'
): string {
  const { visitorId, sessionId } = getTrackedIds();
  const params = new URLSearchParams();
  if (visitorId) params.set('vid', visitorId);
  if (sessionId) params.set('sid', sessionId);
  if (sourcePage) params.set('src', sourcePage);
  const qs = params.toString();
  return `/api/download/${encodeURIComponent(movieId)}/${encodeURIComponent(videoId)}${qs ? `?${qs}` : ''}`;
}

export function trackExternalDownloadClick(
  movieId: string,
  videoId: string,
  fileLabel: string,
  sourcePage = '/'
): void {
  if (typeof window === 'undefined') return;
  const { visitorId, sessionId } = getTrackedIds();
  sendBeaconOrFetch('/api/track/download-click', {
    visitorId,
    sessionId,
    movieId,
    videoId,
    fileLabel,
    sourcePage,
  });
}
