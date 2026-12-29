import React from 'react';

interface IconProps {
  className?: string;
}

export const YouTubeLogoIcon: React.FC<IconProps> = ({ className = 'w-7 h-5' }) => (
  <svg viewBox="0 0 28 20" className={className} aria-hidden="true">
    <path
      d="M27.4 3.1a3.5 3.5 0 0 0-2.46-2.48C22.77 0 14 0 14 0S5.23 0 3.06.62A3.5 3.5 0 0 0 .6 3.1C0 5.3 0 10 0 10s0 4.7.6 6.9a3.5 3.5 0 0 0 2.46 2.48C5.23 20 14 20 14 20s8.77 0 10.94-.62a3.5 3.5 0 0 0 2.46-2.48C28 14.7 28 10 28 10s0-4.7-.6-6.9z"
      fill="#FF0000"
    />
    <path d="M11.2 14.3L18.5 10l-7.3-4.3v8.6z" fill="#FFFFFF" />
  </svg>
);

export const GithubLogoIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="11.2" fill="#181717" />
    <path
      fill="#FFFFFF"
      d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"
    />
  </svg>
);

export const InstagramLogoIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <defs>
      <radialGradient id="seniflex-ig-grad" cx="30%" cy="107%" r="150%">
        <stop offset="0%" stopColor="#fdf497" />
        <stop offset="5%" stopColor="#fdf497" />
        <stop offset="45%" stopColor="#fd5949" />
        <stop offset="60%" stopColor="#d6249f" />
        <stop offset="90%" stopColor="#285AEB" />
      </radialGradient>
    </defs>
    <rect x="1" y="1" width="22" height="22" rx="5.5" fill="url(#seniflex-ig-grad)" />
    <rect
      x="5"
      y="5"
      width="14"
      height="14"
      rx="4"
      fill="none"
      stroke="#FFFFFF"
      strokeWidth="1.75"
    />
    <circle cx="12" cy="12" r="3.3" fill="none" stroke="#FFFFFF" strokeWidth="1.75" />
    <circle cx="16.1" cy="7.9" r="1.05" fill="#FFFFFF" />
  </svg>
);

export const FacebookLogoIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="11.5" fill="#1877F2" />
    <path
      fill="#FFFFFF"
      d="M16.45 15.13l.52-3.4h-3.26V9.52c0-.93.46-1.84 1.92-1.84h1.48V4.79s-1.35-.23-2.64-.23c-2.69 0-4.45 1.63-4.45 4.58v2.59H7.04v3.4h2.98v8.23a11.7 11.7 0 0 0 3.69 0v-8.23h2.74z"
    />
  </svg>
);

export const TelegramLogoIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="seniflex-tg-grad" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#37AEE2" />
        <stop offset="100%" stopColor="#1E96C8" />
      </linearGradient>
    </defs>
    <circle cx="12" cy="12" r="11.5" fill="url(#seniflex-tg-grad)" />
    <path
      fill="#FFFFFF"
      d="M17.3 7.2L6.1 11.5c-.76.3-.75.73-.14.92l2.87.9 6.65-4.2c.31-.19.6-.09.37.12l-5.39 4.86-.2 2.98c.29 0 .42-.13.58-.29l1.4-1.36 2.91 2.15c.54.3.92.14 1.06-.5l1.91-9.01c.19-.78-.3-1.14-.82-.91z"
    />
  </svg>
);

export const EmailLogoIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <rect x="1" y="1" width="22" height="22" rx="5" fill="#007AFF" />
    <rect x="4.5" y="6.8" width="15" height="10.4" rx="1.6" fill="#FFFFFF" />
    <path
      d="M5 7.4L12 12.7L19 7.4"
      fill="none"
      stroke="#007AFF"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const LinkedInLogoIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="11.5" fill="#0A66C2" />
    <path
      fill="#FFFFFF"
      d="M8.3 9.7H5.9v7.5h2.4V9.7zm-1.2-3.75a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zM18.2 12.9c0-2.12-1.13-3.35-2.82-3.35-1.24 0-1.93.67-2.25 1.18V9.7h-2.36c.03.64 0 7.5 0 7.5h2.36v-4.18c0-.23.02-.45.09-.61.18-.45.59-.92 1.28-.92.91 0 1.32.69 1.32 1.7v4.01h2.38v-4.3z"
    />
  </svg>
);
