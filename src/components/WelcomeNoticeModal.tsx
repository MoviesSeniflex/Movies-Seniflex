import React, { useEffect } from 'react';
import {
  DEFAULT_WELCOME_NOTICE_MESSAGE,
  DEFAULT_WELCOME_NOTICE_TITLE,
  sanitizeSocialLink,
} from '../utils/welcomeNoticeLogic';

interface WelcomeNoticeModalProps {
  isOpen: boolean;
  title?: string;
  message?: string;
  telegramUrl?: string;
  instagramUrl?: string;
  youtubeUrl?: string;
  onCloseSession: () => void;
  onHideForSevenDays: () => void;
}

const SNOW_PARTICLES: Array<{ left: string; top: string; size: number; opacity: number; blur?: boolean }> = [
  { left: '6%', top: '12%', size: 4, opacity: 0.75 },
  { left: '14%', top: '4%', size: 3, opacity: 0.55 },
  { left: '22%', top: '18%', size: 3, opacity: 0.7 },
  { left: '31%', top: '7%', size: 5, opacity: 0.9 },
  { left: '38%', top: '15%', size: 2, opacity: 0.6 },
  { left: '47%', top: '5%', size: 3, opacity: 0.85 },
  { left: '54%', top: '11%', size: 4, opacity: 0.7 },
  { left: '62%', top: '3%', size: 3, opacity: 0.65 },
  { left: '71%', top: '16%', size: 5, opacity: 0.8 },
  { left: '80%', top: '9%', size: 3, opacity: 0.7 },
  { left: '89%', top: '6%', size: 4, opacity: 0.85 },
  { left: '95%', top: '19%', size: 3, opacity: 0.6 },
  { left: '4%', top: '34%', size: 3, opacity: 0.65 },
  { left: '11%', top: '46%', size: 5, opacity: 0.8, blur: true },
  { left: '19%', top: '28%', size: 4, opacity: 0.75 },
  { left: '27%', top: '41%', size: 3, opacity: 0.55 },
  { left: '75%', top: '31%', size: 4, opacity: 0.75 },
  { left: '83%', top: '43%', size: 5, opacity: 0.85 },
  { left: '92%', top: '36%', size: 3, opacity: 0.65 },
  { left: '8%', top: '64%', size: 4, opacity: 0.75 },
  { left: '16%', top: '78%', size: 3, opacity: 0.6 },
  { left: '25%', top: '71%', size: 5, opacity: 0.85 },
  { left: '34%', top: '86%', size: 4, opacity: 0.7 },
  { left: '43%', top: '92%', size: 3, opacity: 0.65 },
  { left: '52%', top: '82%', size: 5, opacity: 0.85, blur: true },
  { left: '61%', top: '89%', size: 4, opacity: 0.75 },
  { left: '69%', top: '77%', size: 3, opacity: 0.7 },
  { left: '78%', top: '84%', size: 5, opacity: 0.9 },
  { left: '86%', top: '68%', size: 4, opacity: 0.8 },
  { left: '94%', top: '79%', size: 3, opacity: 0.6 },
  { left: '12%', top: '93%', size: 3, opacity: 0.55 },
  { left: '66%', top: '65%', size: 4, opacity: 0.75 },
];

const TelegramIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="w-7 h-7 shrink-0" aria-hidden="true">
    <circle cx="12" cy="12" r="12" fill="#229ED9" />
    <path
      d="M17.3 7.2L5.8 11.7c-.8.3-.8.8-.1 1l3 .9 6.9-4.3c.3-.2.6-.1.4.1l-5.6 5-.2 3.1c.3 0 .4-.1.6-.3l1.5-1.4 3.1 2.3c.6.3 1 .1 1.1-.5l2-9.5c.2-.8-.3-1.2-.8-.9z"
      fill="#ffffff"
    />
  </svg>
);

const InstagramIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="w-7 h-7 shrink-0" aria-hidden="true">
    <defs>
      <linearGradient id="seniflexIgGrad" x1="0%" y1="100%" x2="100%" y2="0%">
        <stop offset="0%" stopColor="#feda75" />
        <stop offset="30%" stopColor="#fa7e1e" />
        <stop offset="60%" stopColor="#d62976" />
        <stop offset="100%" stopColor="#4f5bd5" />
      </linearGradient>
    </defs>
    <rect width="24" height="24" rx="6" fill="url(#seniflexIgGrad)" />
    <rect
      x="5.2"
      y="5.2"
      width="13.6"
      height="13.6"
      rx="4"
      fill="none"
      stroke="#ffffff"
      strokeWidth="1.9"
    />
    <circle cx="12" cy="12" r="3.2" fill="none" stroke="#ffffff" strokeWidth="1.9" />
    <circle cx="16.1" cy="7.9" r="1" fill="#ffffff" />
  </svg>
);

const YouTubeIcon: React.FC = () => (
  <svg viewBox="0 0 24 24" className="w-7 h-7 shrink-0" aria-hidden="true">
    <rect x="1.5" y="4.5" width="21" height="15" rx="4" fill="#FF0000" />
    <path d="M10 8.8l5.8 3.2-5.8 3.2V8.8z" fill="#ffffff" />
  </svg>
);

export const WelcomeNoticeModal: React.FC<WelcomeNoticeModalProps> = ({
  isOpen,
  title,
  message,
  telegramUrl,
  instagramUrl,
  youtubeUrl,
  onCloseSession,
  onHideForSevenDays,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseSession();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCloseSession]);

  if (!isOpen) return null;

  const displayTitle = (title || '').trim() || DEFAULT_WELCOME_NOTICE_TITLE;
  const displayMessage = (message || '').trim() || DEFAULT_WELCOME_NOTICE_MESSAGE;

  const channels = [
    {
      label: 'Telegram',
      href: sanitizeSocialLink(telegramUrl) || 'https://t.me',
      Icon: TelegramIcon,
    },
    {
      label: 'Instagram',
      href: sanitizeSocialLink(instagramUrl) || 'https://instagram.com',
      Icon: InstagramIcon,
    },
    {
      label: 'YouTube',
      href: sanitizeSocialLink(youtubeUrl) || 'https://www.youtube.com/@movieworldbd01',
      Icon: YouTubeIcon,
    },
  ];

  return (
    <div
      data-ad-overlay="true"
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-[#0b0f19]/70 backdrop-blur-[5px] overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-notice-heading"
    >
      {/* Subtle deterministic snow / star particles behind the notice card */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {SNOW_PARTICLES.map((p, i) => (
          <span
            key={i}
            className="absolute rounded-full bg-white"
            style={{
              left: p.left,
              top: p.top,
              width: `${p.size}px`,
              height: `${p.size}px`,
              opacity: p.opacity,
              filter: p.blur ? 'blur(0.7px)' : undefined,
            }}
          />
        ))}
      </div>

      {/* Centered White Notice Card */}
      <div className="relative z-10 w-full max-w-[540px] rounded-2xl bg-white text-slate-900 shadow-[0_24px_70px_rgba(0,0,0,0.55)] p-6 sm:p-7">
        <h2
          id="welcome-notice-heading"
          className="text-[26px] leading-tight font-extrabold tracking-tight text-[#111827]"
        >
          {displayTitle}
        </h2>

        <p className="mt-3 text-[15px] leading-relaxed text-[#374151]">
          {displayMessage}
        </p>

        <div className="mt-6 text-center">
          <h3 className="text-[19px] font-semibold text-[#1f2937]">
            Groups &amp; Channels
          </h3>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-7 gap-y-3 sm:gap-x-10">
            {channels.map(({ label, href, Icon }) => (
              <a
                key={label}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2.5 text-[15px] font-medium text-[#374151] hover:text-[#111827] transition-transform hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 rounded-md"
              >
                <Icon />
                <span>{label}</span>
              </a>
            ))}
          </div>
        </div>

        <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onHideForSevenDays}
            className="px-4 py-2.5 rounded-lg bg-[#d1d5db] hover:bg-[#c4c9d0] text-[14px] font-medium text-[#1f2937] transition-colors cursor-pointer"
          >
            Don&apos;t Show Again for 7 Days
          </button>

          <button
            type="button"
            onClick={onCloseSession}
            className="px-5 py-2.5 rounded-lg bg-[#2563eb] hover:bg-[#1d4ed8] text-[14px] font-semibold text-white transition-colors cursor-pointer shadow-sm"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
