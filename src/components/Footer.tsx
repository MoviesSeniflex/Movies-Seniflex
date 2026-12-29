import React, { useRef } from 'react';
import { ExternalLink } from 'lucide-react';
import { SiteSettings } from '../types/admin';
import { sanitizeSafeImageSrc } from '../utils/adminLogic';
import {
  EmailLogoIcon,
  FacebookLogoIcon,
  GithubLogoIcon,
  InstagramLogoIcon,
  LinkedInLogoIcon,
  TelegramLogoIcon,
  YouTubeLogoIcon,
} from './BrandSocialIcons';

export type TutorialKey = 'android-chrome' | 'windows-firefox' | 'windows-chrome' | 'windows-edge';

interface FooterProps {
  onOpenPrivacy: () => void;
  onOpenTutorial: (tutorial: TutorialKey) => void;
  onOpenSubscribeModal?: () => void;
  onSecretAdminTrigger?: () => void;
  siteSettings?: Partial<SiteSettings>;
}

const DNS_STEPS = [
  'Open Chrome on your Android device and tap the three-dot menu icon in the top-right corner.',
  'Select "Settings" from the dropdown menu.',
  'Scroll down to the "Basics" or "Advanced" section and tap "Privacy and security".',
  'Tap on "Use secure DNS" to open the secure DNS settings.',
  'Ensure the "Use secure DNS" toggle is switched ON.',
  'Select "Choose another provider" instead of using your current service provider.',
  'From the dropdown list, choose "Cloudflare (1.1.1.1)" for fast and reliable resolution.',
  'Restart Chrome and reload Movies Seniflex to enjoy uninterrupted access.',
];

export const Footer: React.FC<FooterProps> = ({
  onOpenPrivacy,
  onOpenTutorial,
  onSecretAdminTrigger,
  siteSettings,
}) => {
  const tapStateRef = useRef<{ count: number; lastTapAt: number }>({
    count: 0,
    lastTapAt: 0,
  });

  const handleTaglineTap = () => {
    if (!onSecretAdminTrigger) return;
    const now = Date.now();
    const prev = tapStateRef.current;
    const nextCount = now - prev.lastTapAt <= 2000 ? prev.count + 1 : 1;
    tapStateRef.current = { count: nextCount, lastTapAt: now };
    if (nextCount >= 5) {
      tapStateRef.current = { count: 0, lastTapAt: 0 };
      onSecretAdminTrigger();
    }
  };
  const youtubeUrl = sanitizeSafeImageSrc(
    siteSettings?.social_youtube || '',
    'https://www.youtube.com/@movieworldbd01'
  );
  const emailVal = siteSettings?.social_email?.trim() || 'contact@moviesseniflex.com';
  const siteName = siteSettings?.site_name?.trim() || 'Movies Seniflex';
  const siteTagline = siteSettings?.site_tagline?.trim() || 'Made with love';

  const socialLinks = [
    { name: 'Github', href: sanitizeSafeImageSrc(siteSettings?.social_github || '', 'https://github.com'), Icon: GithubLogoIcon },
    { name: 'Instagram', href: sanitizeSafeImageSrc(siteSettings?.social_instagram || '', 'https://instagram.com'), Icon: InstagramLogoIcon },
    { name: 'Facebook', href: sanitizeSafeImageSrc(siteSettings?.social_facebook || '', 'https://facebook.com'), Icon: FacebookLogoIcon },
    { name: 'Telegram', href: sanitizeSafeImageSrc(siteSettings?.social_telegram || '', 'https://t.me'), Icon: TelegramLogoIcon },
    { name: 'Email', href: `mailto:${emailVal}`, Icon: EmailLogoIcon },
    { name: 'LinkedIn', href: sanitizeSafeImageSrc(siteSettings?.social_linkedin || '', 'https://linkedin.com'), Icon: LinkedInLogoIcon },
  ];

  const tutorials: Array<{ key: TutorialKey; label: string }> = [
    { key: 'android-chrome', label: 'For Chrome on Android: Watch Tutorial' },
    { key: 'windows-firefox', label: 'For Firefox on Windows: Watch Tutorial' },
    { key: 'windows-chrome', label: 'For Chrome on Windows: Watch Tutorial' },
    { key: 'windows-edge', label: 'For Microsoft Edge on Windows: Watch Tutorial' },
  ];

  return (
    <footer className="mt-14 border-t border-white/10 bg-[#131a29] text-[#cbd5e1]">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-12 space-y-12">
        {/* 1. YouTube Subscribe Section */}
        <section className="text-center space-y-4 max-w-2xl mx-auto">
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#f8fafc]">
            Subscribe to Our YouTube Channel
          </h2>
          <p className="text-sm text-[#94a3b8] leading-relaxed">
            Stay up-to-date with our latest videos, updates, and exclusive content. Don&apos;t miss out on anything!
          </p>
          <div className="pt-1">
            <a
              href={youtubeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-3 px-7 py-3.5 rounded-xl bg-[#343e4e] hover:bg-[#3f4b5e] text-sm sm:text-base font-semibold text-[#f8fafc] shadow-lg transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-[#f5b915]"
            >
              <YouTubeLogoIcon className="w-7 h-5 shrink-0" />
              <span>Subscribe Now</span>
            </a>
          </div>
        </section>

        {/* 2. Social Links Row */}
        <section className="text-center space-y-4">
          <h3 className="font-display text-xl font-bold text-[#e2e8f0]">
            Social links
          </h3>
          <div className="flex flex-wrap items-center justify-center gap-x-7 gap-y-3">
            {socialLinks.map(({ name, href, Icon }) => (
              <a
                key={name}
                href={href}
                target={href.startsWith('mailto:') ? undefined : '_blank'}
                rel={href.startsWith('mailto:') ? undefined : 'noopener noreferrer'}
                className="inline-flex items-center gap-2 text-sm sm:text-base font-medium text-[#2ea3f2] hover:text-[#60a5fa] transition-colors"
              >
                <Icon className="w-6 h-6 shrink-0" />
                <span>{name}</span>
              </a>
            ))}
          </div>
        </section>

        {/* 3. DNS Troubleshooting Guide Box */}
        <section className="bg-transparent border-0 rounded-none p-0 max-w-4xl mx-auto space-y-6">
          <h3 className="font-display text-lg sm:text-xl font-bold text-[#f8fafc]">
            Facing Issues Accessing {siteName}? Here&apos;s a Quick Fix!
          </h3>

          <ol className="space-y-2.5 text-xs sm:text-sm text-[#cbd5e1] list-decimal list-inside leading-relaxed">
            {DNS_STEPS.map((step, index) => (
              <li key={index} className="pl-1">
                {step}
              </li>
            ))}
          </ol>

          <div className="pt-3 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {tutorials.map((tut) => (
              <button
                key={tut.key}
                type="button"
                onClick={() => onOpenTutorial(tut.key)}
                className="inline-flex items-center gap-2 text-left text-xs sm:text-sm font-semibold text-[#14b8a6] hover:text-[#f5b915] transition-colors cursor-pointer py-1"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{tut.label}</span>
              </button>
            ))}
          </div>
        </section>

        {/* 4. Safety Disclaimers & Bottom Credit */}
        <section className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 border-t border-white/10 text-xs leading-relaxed text-[#94a3b8]">
          <div className="space-y-1.5">
            <h4 className="font-display text-sm font-bold text-[#f8fafc]">
              User Safety
            </h4>
            <p>
              {siteName} prioritizes a clean, distraction-free browsing experience. Always verify you are visiting our official domain and never share personal credentials on unverified third-party mirrors.
            </p>
          </div>

          <div className="space-y-1.5">
            <h4 className="font-display text-sm font-bold text-[#f8fafc]">
              Content Safety
            </h4>
            <p>
              {siteName} does not host copyrighted files on its own servers and only indexes publicly accessible metadata and stream embeds. For rights inquiries, contact{' '}
              <a
                href={`mailto:${emailVal}`}
                className="text-[#14b8a6] hover:text-[#f5b915] underline"
              >
                {emailVal}
              </a>
              .
            </p>
          </div>

          <div className="space-y-1.5">
            <h4 className="font-display text-sm font-bold text-[#f8fafc]">
              Privacy Policy
            </h4>
            <p>
              Watch Later lists and preferences are saved strictly in your browser&apos;s local storage with zero tracking cookies.{' '}
              <button
                type="button"
                onClick={onOpenPrivacy}
                className="text-[#f5b915] hover:underline font-semibold cursor-pointer"
              >
                See Privacy Policy
              </button>
            </p>
          </div>
        </section>

        {/* Bottom Official Website & Credit */}
        <div className="pt-6 border-t border-white/10 text-center space-y-2 text-xs sm:text-sm">
          <p className="text-[#94a3b8]">
            {siteName} Official Website:{' '}
            <a
              href="https://www.moviesseniflex.com"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#f5b915] hover:underline font-semibold"
            >
              https://www.moviesseniflex.com
            </a>
          </p>
          <p
            onClick={handleTaglineTap}
            className="text-[#f8fafc] font-semibold select-none"
          >
            ❤️ {siteTagline}
          </p>
        </div>
      </div>
    </footer>
  );
};
