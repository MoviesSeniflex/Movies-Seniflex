import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import type { AdItem, AdPlacementKey, AdsGlobalConfig } from '../types/admin';
import {
  buildSandboxedAdSrcDoc,
  canTriggerClickAdNow,
  extractAdHostLabel,
  getDirectAdRedirectUrl,
  pickNextSequentialAd,
  sanitizeAdUrl,
  type AdTriggerState,
} from '../utils/adsLogic';
import { trackAdClick } from '../utils/visitorTracker';

interface AdOverlayModalProps {
  ad: AdItem;
  displayPosition?: number;
  totalEligible?: number;
  onClose: () => void;
  previewMode?: boolean;
}

export const AdOverlayModal: React.FC<AdOverlayModalProps> = ({
  ad,
  displayPosition,
  totalEligible,
  onClose,
  previewMode = false,
}) => {
  const initialWait = Math.max(0, Math.min(120, Math.round(Number(ad.durationSeconds ?? 5))));
  const [secondsLeft, setSecondsLeft] = useState(initialWait);

  useEffect(() => {
    setSecondsLeft(Math.max(0, Math.min(120, Math.round(Number(ad.durationSeconds ?? 5)))));
  }, [ad.id, ad.durationSeconds]);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [secondsLeft]);

  const safeTargetUrl = sanitizeAdUrl(ad.targetUrl);
  const safeImageUrl = sanitizeAdUrl(ad.imageUrl);
  const hostLabel = extractAdHostLabel(safeTargetUrl);
  const canClose = previewMode || secondsLeft <= 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ad.title || 'Sponsored advertisement'}
      data-ad-overlay="true"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-xs p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget && canClose) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-[460px] rounded-2xl bg-[#131a29] border border-white/15 shadow-2xl overflow-hidden text-[#f8fafc]">
        {/* Top Bar: AD badge + sequence indicator + countdown / close button */}
        <div className="px-4 py-2.5 bg-[#0e131f]/90 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-1.5 py-0.5 rounded bg-[#f5b915] text-[#0e131f] text-[10px] font-bold tracking-wider uppercase shrink-0">
              {previewMode ? 'AD PREVIEW' : 'AD'}
            </span>
            {displayPosition && totalEligible && totalEligible > 1 && (
              <span className="text-[11px] font-medium text-[#94a3b8] tabular-nums shrink-0">
                {displayPosition}/{totalEligible}
              </span>
            )}
            <span className="text-xs font-semibold text-[#e2e8f0] truncate">{ad.title}</span>
          </div>

          <button
            type="button"
            disabled={!canClose}
            onClick={onClose}
            aria-label={canClose ? 'Close advertisement' : `Close available in ${secondsLeft} seconds`}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors shrink-0 ${
              canClose
                ? 'bg-white/10 hover:bg-white/20 text-white cursor-pointer'
                : 'bg-white/5 text-[#94a3b8] cursor-not-allowed'
            }`}
          >
            {canClose ? (
              <>
                <span>Close</span>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </>
            ) : (
              <span className="tabular-nums">Skip in {secondsLeft}s</span>
            )}
          </button>
        </div>

        {/* Ad Content */}
        <div className="p-4 sm:p-5 space-y-4">
          {ad.adType === 'embed' && ad.htmlCode.trim() ? (
            <div className="w-full rounded-xl overflow-hidden bg-[#0e131f] border border-white/10 min-h-[220px]">
              <iframe
                title={ad.title || 'Sponsored content'}
                srcDoc={buildSandboxedAdSrcDoc(ad.htmlCode)}
                sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
                referrerPolicy="no-referrer"
                className="w-full h-[260px] border-0 bg-transparent"
              />
            </div>
          ) : ad.adType === 'image' && safeImageUrl ? (
            safeTargetUrl ? (
              <a
                href={safeTargetUrl}
                target="_blank"
                rel="noopener noreferrer sponsored"
                onClick={() => {
                  if (!previewMode) {
                    trackAdClick({ adId: ad.id, targetUrl: safeTargetUrl, placement: 'anywhere' });
                  }
                  onClose();
                }}
                className="block w-full rounded-xl overflow-hidden bg-[#0e131f] border border-white/10 group"
              >
                <img
                  src={safeImageUrl}
                  alt={ad.title}
                  referrerPolicy="no-referrer"
                  className="block w-full max-h-[320px] object-contain mx-auto transition-transform duration-200 group-hover:scale-[1.02]"
                />
              </a>
            ) : (
              <div className="w-full rounded-xl overflow-hidden bg-[#0e131f] border border-white/10">
                <img
                  src={safeImageUrl}
                  alt={ad.title}
                  referrerPolicy="no-referrer"
                  className="block w-full max-h-[320px] object-contain mx-auto"
                />
              </div>
            )
          ) : (
            <div className="rounded-xl bg-[#1a2232] border border-white/10 p-5 text-center space-y-2">
              <p className="font-display text-lg font-bold text-[#f8fafc]">{ad.title}</p>
              {hostLabel && (
                <p className="text-xs text-[#14b8a6] font-medium truncate">{hostLabel}</p>
              )}
              <p className="text-xs text-[#94a3b8]">
                Sponsored link — tap the button below to open in a new tab.
              </p>
            </div>
          )}

          {/* Action Row */}
          <div className="flex items-center justify-end gap-2.5">
            {safeTargetUrl && (
              <a
                href={safeTargetUrl}
                target="_blank"
                rel="noopener noreferrer sponsored"
                onClick={() => {
                  if (!previewMode) {
                    trackAdClick({ adId: ad.id, targetUrl: safeTargetUrl, placement: 'anywhere' });
                    onClose();
                  }
                }}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#14b8a6] hover:brightness-110 text-[#0e131f] text-sm font-bold transition-all"
              >
                <span>{ad.adType === 'image' ? 'Open Offer' : 'Visit Link'}</span>
                <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
              </a>
            )}
            {canClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl bg-[#1f293d] hover:bg-[#2a3752] border border-white/10 text-sm font-semibold text-[#e2e8f0] cursor-pointer"
              >
                Continue
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const STORAGE_STATE_KEY = 'seniflex_ad_rotation_state_v1';

function readStoredRotationState(): AdTriggerState {
  try {
    const raw = sessionStorage.getItem(STORAGE_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AdTriggerState>;
      return {
        sessionStartMs: Number(parsed.sessionStartMs) || Date.now(),
        lastShownAtMs: Number(parsed.lastShownAtMs) || 0,
        shownCount: Number(parsed.shownCount) || 0,
        nextIndex: Number(parsed.nextIndex) || 0,
      };
    }
  } catch {
    // Ignore storage errors
  }
  return {
    sessionStartMs: Date.now(),
    lastShownAtMs: 0,
    shownCount: 0,
    nextIndex: 0,
  };
}

function writeStoredRotationState(state: AdTriggerState): void {
  try {
    sessionStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

function detectClickedAdZones(
  target: EventTarget | null,
  currentViewType: string
): AdPlacementKey[] {
  const zones = new Set<AdPlacementKey>(['anywhere']);
  if (currentViewType === 'home') zones.add('home');
  if (currentViewType === 'watch') zones.add('watch_page');
  if (currentViewType === 'actor-profile' || currentViewType === 'actors-all') {
    zones.add('actor_page');
  }

  if (target instanceof Element) {
    // Explicit zone markers anywhere up the ancestor chain
    let cursor: Element | null = target;
    while (cursor) {
      const marker = cursor.getAttribute('data-ad-zone');
      if (marker) {
        for (const z of marker.split(',')) {
          const clean = z.trim() as AdPlacementKey;
          if (clean) zones.add(clean);
        }
      }
      if (cursor.tagName === 'ARTICLE') {
        zones.add('movie_card');
      }
      if (cursor.tagName === 'INPUT' && (cursor as HTMLInputElement).type === 'search') {
        zones.add('search');
      }
      if (cursor.tagName === 'NAV' && /categories/i.test(cursor.getAttribute('aria-label') || '')) {
        zones.add('category_nav');
      }
      const ariaLabel = cursor.getAttribute('aria-label') || '';
      const text = (cursor.textContent || '').trim();
      if (/download/i.test(ariaLabel) || /^download$/i.test(text)) {
        zones.add('download_button');
      }
      if (/search/i.test(ariaLabel)) {
        zones.add('search');
      }
      cursor = cursor.parentElement;
    }
  }

  return Array.from(zones);
}

function openAdUrlDirectly(url: string): boolean {
  const safeUrl = sanitizeAdUrl(url);
  if (!safeUrl || typeof document === 'undefined') return false;
  const anchor = document.createElement('a');
  anchor.href = safeUrl;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer sponsored';
  anchor.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;';
  anchor.setAttribute('data-ad-direct-link', 'true');
  document.body.appendChild(anchor);
  anchor.click();
  // Defer removal slightly so every browser finishes dispatching the new-tab navigation
  window.setTimeout(() => {
    anchor.remove();
  }, 150);
  return true;
}

interface AdOverlayManagerProps {
  ads: AdItem[];
  config: AdsGlobalConfig;
  currentViewType: string;
}

export const AdOverlayManager: React.FC<AdOverlayManagerProps> = ({
  ads,
  config,
  currentViewType,
}) => {
  const [activeOverlay, setActiveOverlay] = useState<{
    ad: AdItem;
    displayPosition: number;
    totalEligible: number;
  } | null>(null);

  const stateRef = useRef<AdTriggerState>(readStoredRotationState());
  const isDispatchingRef = useRef(false);
  const latestPropsRef = useRef({ ads, config, currentViewType, isOpen: false });

  useEffect(() => {
    latestPropsRef.current = {
      ads,
      config,
      currentViewType,
      isOpen: Boolean(activeOverlay),
    };
  }, [ads, config, currentViewType, activeOverlay]);

  const activeCount = useMemo(() => ads.filter((a) => a.isActive).length, [ads]);

  useEffect(() => {
    if (currentViewType === 'admin' || !config.enabled || activeCount === 0) {
      return;
    }

    const handleClick = (event: MouseEvent) => {
      if (isDispatchingRef.current) return;
      const { ads: liveAds, config: liveConfig, currentViewType: viewType, isOpen } =
        latestPropsRef.current;
      if (viewType === 'admin' || isOpen || !liveConfig.enabled) return;

      const target = event.target;
      if (
        target instanceof Element &&
        (target.closest('[data-ad-overlay="true"]') ||
          target.closest('[data-ad-direct-link="true"]'))
      ) {
        return;
      }

      const nowMs = Date.now();
      if (!canTriggerClickAdNow(liveConfig, stateRef.current, nowMs)) {
        return;
      }

      const clickedZones = detectClickedAdZones(target, viewType);
      const picked = pickNextSequentialAd(
        liveAds,
        liveConfig,
        clickedZones,
        stateRef.current.nextIndex
      );
      if (!picked) return;

      const directUrl = getDirectAdRedirectUrl(picked.ad);
      const nextState: AdTriggerState = {
        sessionStartMs: stateRef.current.sessionStartMs,
        lastShownAtMs: nowMs,
        shownCount: stateRef.current.shownCount + 1,
        nextIndex: picked.nextIndex,
      };

      if (directUrl) {
        stateRef.current = nextState;
        writeStoredRotationState(nextState);
        const primaryZone =
          clickedZones.find((z) => z !== 'anywhere' && z !== 'home') ||
          clickedZones[0] ||
          'anywhere';
        trackAdClick({ adId: picked.ad.id, targetUrl: directUrl, placement: primaryZone });
        isDispatchingRef.current = true;
        try {
          openAdUrlDirectly(directUrl);
        } finally {
          isDispatchingRef.current = false;
        }
        return;
      }

      // Skip invalid link ads without displaying an empty modal
      if (picked.ad.adType === 'link') {
        stateRef.current = nextState;
        writeStoredRotationState(nextState);
        return;
      }

      // Only non-URL embed/image ads use the in-app overlay container
      stateRef.current = nextState;
      writeStoredRotationState(nextState);
      setActiveOverlay({
        ad: picked.ad,
        displayPosition: picked.displayPosition,
        totalEligible: picked.totalEligible,
      });
    };

    document.addEventListener('click', handleClick, true);
    return () => {
      document.removeEventListener('click', handleClick, true);
    };
  }, [currentViewType, config.enabled, activeCount]);

  if (!activeOverlay || currentViewType === 'admin' || !config.enabled) {
    return null;
  }

  return (
    <AdOverlayModal
      ad={activeOverlay.ad}
      displayPosition={activeOverlay.displayPosition}
      totalEligible={activeOverlay.totalEligible}
      onClose={() => setActiveOverlay(null)}
    />
  );
};
