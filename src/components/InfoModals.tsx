import React from 'react';
import { CheckCircle2, Shield, X } from 'lucide-react';
import { TutorialKey } from './Footer';
import { YouTubeLogoIcon } from './BrandSocialIcons';

interface PrivacyModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PrivacyModal: React.FC<PrivacyModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#131a29] border border-white/10 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 bg-[#1b2436] border-b border-white/10">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#14b8a6]" aria-hidden="true" />
            <h2 id="privacy-modal-title" className="font-display text-lg font-bold text-[#f8fafc]">
              Privacy Policy — Movies Seniflex
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Privacy Policy"
            className="p-1.5 rounded-full text-[#94a3b8] hover:text-[#f8fafc] hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-3.5 text-sm text-[#cbd5e1] leading-relaxed max-h-[75vh] overflow-y-auto">
          <p>
            At <strong className="text-[#f8fafc]">Movies Seniflex</strong>, we believe in clear and transparent privacy practices.
          </p>
          <p>
            <strong className="text-[#f8fafc]">Analytics &amp; Network Data:</strong> To operate the service, prevent abuse, and improve reliability, our backend records an anonymous first-party visitor identifier, IP address, approximate IP-based country/city/ISP (never an exact home address), device/browser type, active session duration, page visits, referral links, and download activity.
          </p>
          <p>
            <strong className="text-[#f8fafc]">No Secret Screen Capture:</strong> We never secretly record or capture your screen. Only standard browser-supported events (such as clicking the in-player Capture button or browser screen-share API requests) may be logged for analytics and abuse monitoring.
          </p>
          <p>
            <strong className="text-[#f8fafc]">Retention &amp; Deletion:</strong> Analytics records are retained strictly for site administration and security (including IP blocking against abuse). Your <strong className="text-[#f5b915]">Watch later</strong> bookmarks stay in your browser&apos;s <code className="text-xs bg-[#1b2436] px-1.5 py-0.5 rounded">localStorage</code>. Site administrators can delete visitor records upon request.
          </p>
          <p>
            For privacy or data deletion requests, reach out to{' '}
            <a href="mailto:contact@moviesseniflex.com" className="text-[#14b8a6] underline">
              contact@moviesseniflex.com
            </a>
            .
          </p>
          <div className="pt-2 text-right">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-[#f5b915] text-[#0e131f] font-bold text-xs cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface TutorialModalProps {
  tutorialKey: TutorialKey | null;
  onClose: () => void;
}

const TUTORIAL_CONTENT: Record<TutorialKey, { title: string; steps: string[] }> = {
  'android-chrome': {
    title: 'Chrome on Android — Cloudflare DNS (1.1.1.1)',
    steps: [
      'Open Google Chrome and tap the 3-dot icon at top right.',
      'Tap Settings -> Privacy and security -> Use secure DNS.',
      'Turn ON "Use secure DNS" and choose "Choose another provider".',
      'Select "Cloudflare (1.1.1.1)" and reload Movies Seniflex.',
    ],
  },
  'windows-firefox': {
    title: 'Firefox on Windows — DNS over HTTPS',
    steps: [
      'Open Firefox Menu (top right) -> Settings -> Privacy & Security.',
      'Scroll down to "DNS over HTTPS" and select "Increased Protection".',
      'Choose "Cloudflare" from the provider dropdown.',
      'Restart Firefox or refresh the Movies Seniflex tab.',
    ],
  },
  'windows-chrome': {
    title: 'Chrome on Windows — Secure DNS Setup',
    steps: [
      'Open Chrome -> Settings -> Privacy and security -> Security.',
      'Scroll to "Use secure DNS" and enable the toggle.',
      'Pick "With Custom" -> select "Cloudflare (1.1.1.1)".',
      'Reload Movies Seniflex.',
    ],
  },
  'windows-edge': {
    title: 'Microsoft Edge on Windows — Secure DNS Setup',
    steps: [
      'Open Edge -> Settings -> Privacy, search, and services.',
      'Scroll down to the Security section and enable "Use secure DNS".',
      'Select "Choose a service provider" and pick "Cloudflare (1.1.1.1)".',
      'Refresh your Movies Seniflex browser window.',
    ],
  },
};

export const TutorialModal: React.FC<TutorialModalProps> = ({ tutorialKey, onClose }) => {
  if (!tutorialKey) return null;
  const info = TUTORIAL_CONTENT[tutorialKey];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tutorial-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#131a29] border border-white/10 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 bg-[#1b2436] border-b border-white/10">
          <h2 id="tutorial-modal-title" className="font-display text-base sm:text-lg font-bold text-[#f8fafc]">
            {info.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Tutorial"
            className="p-1.5 rounded-full text-[#94a3b8] hover:text-[#f8fafc] hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <ol className="space-y-2.5 text-sm text-[#cbd5e1] list-decimal list-inside">
            {info.steps.map((s, idx) => (
              <li key={idx}>{s}</li>
            ))}
          </ol>
          <div className="pt-2 text-right">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-[#14b8a6] text-[#0e131f] font-bold text-xs cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface SubscribeModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SubscribeModal: React.FC<SubscribeModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="subscribe-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#131a29] border border-white/10 shadow-2xl p-6 text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-[#e11d48]/15 border border-[#e11d48]/40 flex items-center justify-center mx-auto">
          <YouTubeLogoIcon className="w-7 h-5" />
        </div>
        <h2 id="subscribe-modal-title" className="font-display text-lg font-bold text-[#f8fafc]">
          Movies Seniflex Official YouTube
        </h2>
        <p className="text-sm text-[#94a3b8]">
          Get instant notifications for trailers, new 2026 releases, and Hindi dubbed premieres.
        </p>
        <div className="flex items-center justify-center gap-2 text-xs font-semibold text-[#14b8a6]">
          <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
          <span>Channel updates active — Made with love</span>
        </div>
        <div className="flex items-center justify-center gap-3 pt-2">
          <a
            href="https://www.youtube.com"
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-[#e11d48] text-white font-bold text-xs hover:brightness-110 transition-all"
          >
            Open YouTube Channel
          </a>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-[#1b2436] text-[#cbd5e1] font-semibold text-xs border border-white/10 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
