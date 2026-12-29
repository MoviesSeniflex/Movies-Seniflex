import React, { useEffect, useState } from 'react';
import type { AdItem, AdsGlobalConfig } from '../types/admin';
import {
  buildSandboxedAdSrcDoc,
  getMatchingBannerAds,
  sanitizeAdUrl,
} from '../utils/adsLogic';
import { trackAdClick } from '../utils/visitorTracker';

interface InlineBannerAdProps {
  ads: AdItem[];
  config: AdsGlobalConfig;
  slot: 'banner_home' | 'banner_watch';
}

export const InlineBannerAd: React.FC<InlineBannerAdProps> = ({ ads, config, slot }) => {
  const banners = getMatchingBannerAds(ads, config, slot);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (banners.length <= 1) return;
    const current = banners[index % banners.length];
    const waitSec = Math.max(5, Math.min(120, Number(current?.durationSeconds) || 10));
    const timer = window.setTimeout(() => {
      setIndex((prev) => (prev + 1) % banners.length);
    }, waitSec * 1000);
    return () => window.clearTimeout(timer);
  }, [banners, index]);

  if (!config.enabled || banners.length === 0) return null;

  const ad = banners[index % banners.length];
  const safeImageUrl = sanitizeAdUrl(ad.imageUrl);
  const safeTargetUrl = sanitizeAdUrl(ad.targetUrl);

  return (
    <div
      data-ad-overlay="true"
      className="relative rounded-xl overflow-hidden bg-[#1a2232]/80 border border-white/10 p-2 sm:p-2.5"
      aria-label="Sponsored banner"
    >
      <span className="absolute top-2 left-2 z-10 px-1.5 py-0.5 rounded bg-black/75 text-[#f5b915] text-[9px] font-bold tracking-wider uppercase">
        AD
      </span>

      {ad.adType === 'embed' && ad.htmlCode.trim() ? (
        <iframe
          title={ad.title || 'Banner ad'}
          srcDoc={buildSandboxedAdSrcDoc(ad.htmlCode)}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
          className="w-full h-[90px] sm:h-[110px] border-0 rounded-lg bg-transparent"
        />
      ) : safeImageUrl ? (
        safeTargetUrl ? (
          <a
            href={safeTargetUrl}
            target="_blank"
            rel="noopener noreferrer sponsored"
            onClick={() =>
              trackAdClick({ adId: ad.id, targetUrl: safeTargetUrl, placement: slot })
            }
            className="block w-full rounded-lg overflow-hidden"
          >
            <img
              src={safeImageUrl}
              alt={ad.title}
              referrerPolicy="no-referrer"
              className="block w-full max-h-[120px] sm:max-h-[150px] object-contain mx-auto rounded-lg"
            />
          </a>
        ) : (
          <img
            src={safeImageUrl}
            alt={ad.title}
            referrerPolicy="no-referrer"
            className="block w-full max-h-[120px] sm:max-h-[150px] object-contain mx-auto rounded-lg"
          />
        )
      ) : null}
    </div>
  );
};
