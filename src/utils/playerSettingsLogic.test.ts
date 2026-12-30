import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQualitySummaryLabel,
  buildYouTubeQualityOptions,
  formatHeightQualityLabel,
  formatSleepCountdown,
  formatSpeedLabel,
  mapYouTubeQualityCode,
} from './playerSettingsLogic.ts';

test('formatSpeedLabel formats normal and custom playback rates cleanly', () => {
  assert.equal(formatSpeedLabel(1), 'Normal');
  assert.equal(formatSpeedLabel(0.25), '0.25');
  assert.equal(formatSpeedLabel(1.5), '1.5');
  assert.equal(formatSpeedLabel(2), '2');
});

test('formatSleepCountdown formats off, minute countdown, hour countdown, and end of video', () => {
  assert.equal(formatSleepCountdown(null, false), 'Off');
  assert.equal(formatSleepCountdown(0, false), 'Off');
  assert.equal(formatSleepCountdown(15 * 60, false), '15:00');
  assert.equal(formatSleepCountdown(65, false), '1:05');
  assert.equal(formatSleepCountdown(3661, false), '1:01:01');
  assert.equal(formatSleepCountdown(null, true), 'End of video');
  assert.equal(formatSleepCountdown(30, true), 'End of video');
});

test('YouTube quality mapping, sorting, and summary label match reference format', () => {
  assert.deepEqual(mapYouTubeQualityCode('hd720'), { label: '720p', height: 720 });
  assert.deepEqual(mapYouTubeQualityCode('auto'), { label: 'Auto' });

  const options = buildYouTubeQualityOptions(['medium', 'hd1080', 'auto', 'hd720', 'hd720', 'large']);
  assert.deepEqual(
    options.map((o) => o.id),
    ['auto', 'hd1080', 'hd720', 'large', 'medium']
  );

  assert.equal(buildQualitySummaryLabel('auto', options, '720p'), 'Auto (720p)');
  assert.equal(buildQualitySummaryLabel('auto', options, ''), 'Auto');
  assert.equal(buildQualitySummaryLabel('hd1080', options, '720p'), '1080p');
});

test('formatHeightQualityLabel snaps common video heights to standard labels', () => {
  assert.equal(formatHeightQualityLabel(0), '');
  assert.equal(formatHeightQualityLabel(720), '720p');
  assert.equal(formatHeightQualityLabel(1080), '1080p');
  assert.equal(formatHeightQualityLabel(480), '480p');
  assert.equal(formatHeightQualityLabel(2160), '2160p');
});
