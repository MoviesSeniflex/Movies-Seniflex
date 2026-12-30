export type SettingsSubmenu =
  | 'main'
  | 'subtitles'
  | 'sleep'
  | 'speed'
  | 'quality'
  | 'server';

export interface PlayerSubtitleOption {
  id: string;
  label: string;
  lang?: string;
}

export interface PlayerQualityOption {
  id: string;
  label: string;
  height?: number;
}

export const PLAYBACK_SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

export interface SleepTimerPreset {
  id: string;
  label: string;
  seconds: number | null; // null = off, -1 = end of video
}

export const SLEEP_TIMER_PRESETS: readonly SleepTimerPreset[] = [
  { id: 'off', label: 'Off', seconds: null },
  { id: '10m', label: '10 minutes', seconds: 10 * 60 },
  { id: '15m', label: '15 minutes', seconds: 15 * 60 },
  { id: '20m', label: '20 minutes', seconds: 20 * 60 },
  { id: '30m', label: '30 minutes', seconds: 30 * 60 },
  { id: '45m', label: '45 minutes', seconds: 45 * 60 },
  { id: '60m', label: '60 minutes', seconds: 60 * 60 },
  { id: 'end', label: 'End of video', seconds: -1 },
] as const;

export function formatSpeedLabel(rate: number): string {
  if (!Number.isFinite(rate) || Math.abs(rate - 1) < 0.001) return 'Normal';
  return `${rate}`;
}

export function formatSleepCountdown(remainingSeconds: number | null, isEndOfVideo: boolean): string {
  if (isEndOfVideo) return 'End of video';
  if (remainingSeconds === null || !Number.isFinite(remainingSeconds) || remainingSeconds <= 0) {
    return 'Off';
  }
  const total = Math.ceil(remainingSeconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = s.toString().padStart(2, '0');
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${ss}`;
  }
  return `${m}:${ss}`;
}

const YT_QUALITY_MAP: Record<string, { label: string; height: number }> = {
  highres: { label: '2160p (4K)', height: 2160 },
  hd2160: { label: '2160p', height: 2160 },
  hd1440: { label: '1440p', height: 1440 },
  hd1080: { label: '1080p', height: 1080 },
  hd720: { label: '720p', height: 720 },
  large: { label: '480p', height: 480 },
  medium: { label: '360p', height: 360 },
  small: { label: '240p', height: 240 },
  tiny: { label: '144p', height: 144 },
};

export function mapYouTubeQualityCode(code: string | null | undefined): {
  label: string;
  height?: number;
} {
  const key = String(code || '').trim().toLowerCase();
  if (!key || key === 'auto' || key === 'default' || key === 'unknown') {
    return { label: 'Auto' };
  }
  return YT_QUALITY_MAP[key] || { label: key.toUpperCase() };
}

export function buildYouTubeQualityOptions(rawCodes: string[]): PlayerQualityOption[] {
  const seen = new Set<string>();
  const specific: PlayerQualityOption[] = [];

  for (const raw of rawCodes) {
    const code = String(raw || '').trim().toLowerCase();
    if (!code || code === 'auto' || code === 'default' || code === 'unknown' || seen.has(code)) {
      continue;
    }
    seen.add(code);
    const mapped = mapYouTubeQualityCode(code);
    specific.push({
      id: code,
      label: mapped.label,
      height: mapped.height,
    });
  }

  specific.sort((a, b) => (b.height || 0) - (a.height || 0));
  return [{ id: 'auto', label: 'Auto' }, ...specific];
}

export function buildQualitySummaryLabel(
  selectedQualityId: string,
  options: PlayerQualityOption[],
  detectedAutoLabel?: string
): string {
  const selected = options.find((opt) => opt.id === selectedQualityId);
  if (selectedQualityId === 'auto' || !selected) {
    const cleanAuto = String(detectedAutoLabel || '').trim();
    if (cleanAuto && cleanAuto.toLowerCase() !== 'auto' && cleanAuto.toLowerCase() !== 'unknown') {
      return `Auto (${cleanAuto})`;
    }
    return 'Auto';
  }
  return selected.label;
}

export function formatHeightQualityLabel(height: number | null | undefined): string {
  const h = Math.round(Number(height) || 0);
  if (h <= 0) return '';
  if (h >= 2000) return '2160p';
  if (h >= 1350) return '1440p';
  if (h >= 1000) return '1080p';
  if (h >= 680) return '720p';
  if (h >= 440) return '480p';
  if (h >= 330) return '360p';
  if (h >= 220) return '240p';
  return `${h}p`;
}
