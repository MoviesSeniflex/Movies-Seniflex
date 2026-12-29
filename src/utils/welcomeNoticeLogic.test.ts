import test from 'node:test';
import assert from 'node:assert/strict';
import {
  arraysEqual,
  buildHideUntilTimestamp,
  movePinnedMovieId,
  sanitizeSocialLink,
  SEVEN_DAYS_MS,
  shouldShowWelcomeNotice,
  togglePinnedMovieId,
} from './welcomeNoticeLogic';

test('shouldShowWelcomeNotice shows on first storefront visit', () => {
  assert.equal(
    shouldShowWelcomeNotice({
      enabledSetting: undefined,
      isAdminView: false,
      hideUntilRaw: null,
      dismissedThisSession: false,
      nowMs: 1_000_000,
    }),
    true
  );
});

test('shouldShowWelcomeNotice hides on admin view and when disabled', () => {
  assert.equal(
    shouldShowWelcomeNotice({
      enabledSetting: 'true',
      isAdminView: true,
      nowMs: 1_000_000,
    }),
    false
  );
  assert.equal(
    shouldShowWelcomeNotice({
      enabledSetting: 'false',
      isAdminView: false,
      nowMs: 1_000_000,
    }),
    false
  );
});

test('shouldShowWelcomeNotice respects session close and 7-day hide expiry', () => {
  const now = 1_700_000_000_000;
  assert.equal(
    shouldShowWelcomeNotice({
      isAdminView: false,
      dismissedThisSession: true,
      nowMs: now,
    }),
    false
  );

  const hideUntil = String(buildHideUntilTimestamp(now));
  assert.equal(Number(hideUntil), now + SEVEN_DAYS_MS);
  assert.equal(
    shouldShowWelcomeNotice({
      isAdminView: false,
      hideUntilRaw: hideUntil,
      nowMs: now + 1000,
    }),
    false
  );
  assert.equal(
    shouldShowWelcomeNotice({
      isAdminView: false,
      hideUntilRaw: hideUntil,
      nowMs: now + SEVEN_DAYS_MS + 1,
    }),
    true
  );
  assert.equal(
    shouldShowWelcomeNotice({
      isAdminView: false,
      hideUntilRaw: 'not-a-number',
      nowMs: now,
    }),
    true
  );
});

test('sanitizeSocialLink allows only http(s) URLs', () => {
  assert.equal(sanitizeSocialLink('https://t.me/seniflex'), 'https://t.me/seniflex');
  assert.equal(sanitizeSocialLink('http://instagram.com/x'), 'http://instagram.com/x');
  assert.equal(sanitizeSocialLink('javascript:alert(1)'), '');
  assert.equal(sanitizeSocialLink(''), '');
});

test('HOME SHOW FIRST pinned movie queue helpers toggle and reorder cleanly', () => {
  assert.deepEqual(togglePinnedMovieId(['m1', 'm2'], 'm3'), ['m1', 'm2', 'm3']);
  assert.deepEqual(togglePinnedMovieId(['m1', 'm2'], 'm1'), ['m2']);
  assert.deepEqual(togglePinnedMovieId(['m1', 'm2'], 'm3', 2), ['m1', 'm2']);

  assert.deepEqual(movePinnedMovieId(['m1', 'm2', 'm3'], 2, -1), ['m1', 'm3', 'm2']);
  assert.deepEqual(movePinnedMovieId(['m1', 'm2', 'm3'], 0, 1), ['m2', 'm1', 'm3']);
  assert.deepEqual(movePinnedMovieId(['m1', 'm2', 'm3'], 0, -1), ['m1', 'm2', 'm3']);

  assert.equal(arraysEqual(['a', 'b'], ['a', 'b']), true);
  assert.equal(arraysEqual(['a', 'b'], ['b', 'a']), false);
});
