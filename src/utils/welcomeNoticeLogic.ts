export const WELCOME_NOTICE_HIDE_KEY = 'seniflex_welcome_notice_hide_until';
export const WELCOME_NOTICE_SESSION_KEY = 'seniflex_welcome_notice_dismissed_session';
export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export const DEFAULT_WELCOME_NOTICE_TITLE = 'Important Notice';
export const DEFAULT_WELCOME_NOTICE_MESSAGE =
  "Don't miss out! Stay connected with us on social media to ensure you never lose access to Movies Seniflex updates and exclusive content.";

export interface WelcomeNoticeCheckInput {
  enabledSetting?: string;
  isAdminView: boolean;
  hideUntilRaw?: string | null;
  dismissedThisSession?: boolean;
  nowMs?: number;
}

export function shouldShowWelcomeNotice({
  enabledSetting,
  isAdminView,
  hideUntilRaw,
  dismissedThisSession = false,
  nowMs = Date.now(),
}: WelcomeNoticeCheckInput): boolean {
  if (isAdminView) return false;
  if (enabledSetting === 'false') return false;
  if (dismissedThisSession) return false;
  if (hideUntilRaw) {
    const hideUntil = Number(hideUntilRaw);
    if (Number.isFinite(hideUntil) && hideUntil > nowMs) {
      return false;
    }
  }
  return true;
}

export function buildHideUntilTimestamp(nowMs: number = Date.now()): number {
  return nowMs + SEVEN_DAYS_MS;
}

export function sanitizeSocialLink(url?: string | null): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

export function togglePinnedMovieId(
  currentIds: string[],
  movieId: string,
  maxCount = 60
): string[] {
  if (currentIds.includes(movieId)) {
    return currentIds.filter((id) => id !== movieId);
  }
  if (currentIds.length >= maxCount) {
    return currentIds;
  }
  return [...currentIds, movieId];
}

export function movePinnedMovieId(
  currentIds: string[],
  index: number,
  direction: -1 | 1
): string[] {
  const target = index + direction;
  if (index < 0 || index >= currentIds.length) return currentIds;
  if (target < 0 || target >= currentIds.length) return currentIds;
  const next = [...currentIds];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}

export function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
