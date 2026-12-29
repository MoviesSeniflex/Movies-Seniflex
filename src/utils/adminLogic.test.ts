import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchesHomepageSection,
  matchesMovieLinkFilter,
  summarizeMovieLinks,
} from './adminLogic.ts';

test('summarizeMovieLinks accurately counts stream and download links', () => {
  assert.deepEqual(summarizeMovieLinks([]), {
    hasStream: false,
    hasDownload: false,
    streamCount: 0,
    downloadCount: 0,
    downloadQualities: [],
    mode: 'none',
  });

  assert.deepEqual(
    summarizeMovieLinks([
      { mp4_url: 'https://cdn.example.com/movie.mp4', hls_url: '', download_url: '', quality: '1080p' },
    ]),
    {
      hasStream: true,
      hasDownload: false,
      streamCount: 1,
      downloadCount: 0,
      downloadQualities: [],
      mode: 'stream',
    }
  );

  assert.deepEqual(
    summarizeMovieLinks([
      { mp4_url: '', hls_url: '   ', download_url: 'https://dl.example.com/1080.mp4', quality: '1080p' },
      { mp4_url: '', hls_url: '', download_url: 'https://dl.example.com/720.mp4', quality: '720p' },
      { mp4_url: '', hls_url: '', download_url: 'https://dl.example.com/1080-mirror.mp4', quality: '1080p' },
    ]),
    {
      hasStream: false,
      hasDownload: true,
      streamCount: 0,
      downloadCount: 3,
      downloadQualities: ['1080p', '720p'],
      mode: 'download',
    }
  );

  assert.deepEqual(
    summarizeMovieLinks([
      { mp4_url: 'https://cdn.example.com/watch', download_url: 'https://dl.example.com/1080.mp4', quality: '1080p' },
      { hls_url: 'https://cdn.example.com/master.m3u8', download_url: 'https://dl.example.com/720.mp4', quality: '720p' },
    ]),
    {
      hasStream: true,
      hasDownload: true,
      streamCount: 2,
      downloadCount: 2,
      downloadQualities: ['1080p', '720p'],
      mode: 'both',
    }
  );
});

test('matchesMovieLinkFilter filters all link modes correctly', () => {
  const none = [{ mp4_url: '', hls_url: '', download_url: '' }];
  const streamOnly = [{ mp4_url: 'https://cdn.example.com/a.mp4', download_url: '' }];
  const dlOnly = [{ mp4_url: '', download_url: 'https://dl.example.com/a.mp4' }];
  const both = [{ hls_url: 'https://cdn.example.com/a.m3u8', download_url: 'https://dl.example.com/a.mp4' }];

  assert.equal(matchesMovieLinkFilter(none, ''), true);
  assert.equal(matchesMovieLinkFilter(both, ''), true);

  assert.equal(matchesMovieLinkFilter(none, 'no-links'), true);
  assert.equal(matchesMovieLinkFilter(streamOnly, 'no-links'), false);
  assert.equal(matchesMovieLinkFilter(dlOnly, 'no-links'), false);

  assert.equal(matchesMovieLinkFilter(streamOnly, 'has-stream'), true);
  assert.equal(matchesMovieLinkFilter(both, 'has-stream'), true);
  assert.equal(matchesMovieLinkFilter(dlOnly, 'has-stream'), false);

  assert.equal(matchesMovieLinkFilter(dlOnly, 'has-download'), true);
  assert.equal(matchesMovieLinkFilter(both, 'has-download'), true);
  assert.equal(matchesMovieLinkFilter(streamOnly, 'has-download'), false);

  assert.equal(matchesMovieLinkFilter(both, 'has-both'), true);
  assert.equal(matchesMovieLinkFilter(streamOnly, 'has-both'), false);
  assert.equal(matchesMovieLinkFilter(dlOnly, 'has-both'), false);

  assert.equal(matchesMovieLinkFilter(streamOnly, 'has-any'), true);
  assert.equal(matchesMovieLinkFilter(dlOnly, 'has-any'), true);
  assert.equal(matchesMovieLinkFilter(both, 'has-any'), true);
  assert.equal(matchesMovieLinkFilter(none, 'has-any'), false);
});

test('matchesHomepageSection mirrors homepage section rules', () => {
  const movie = {
    id: 'm1',
    sections: ['bollywood', 'custom-sec'],
    categories: ['Bollywood', 'New Release'],
    genres: ['Action', 'Thriller'],
    hasStream: false,
  };

  assert.equal(matchesHomepageSection(movie, { id: 'all', ruleType: 'all-recent' }), true);
  assert.equal(matchesHomepageSection(movie, { id: 'dl', ruleType: 'download-only' }), true);
  assert.equal(
    matchesHomepageSection({ ...movie, hasStream: true }, { id: 'dl', ruleType: 'download-only' }),
    false
  );
  assert.equal(matchesHomepageSection(movie, { id: 'b', ruleType: 'section', ruleValue: 'bollywood' }), true);
  assert.equal(matchesHomepageSection(movie, { id: 's', ruleType: 'section', ruleValue: 'south-regional' }), false);
  assert.equal(matchesHomepageSection(movie, { id: 'cat', ruleType: 'category', ruleValue: 'new release' }), true);
  assert.equal(matchesHomepageSection(movie, { id: 'gen', ruleType: 'genre', ruleValue: 'thriller' }), true);
  assert.equal(matchesHomepageSection(movie, { id: 'gen2', ruleType: 'genre', ruleValue: 'comedy' }), false);
  assert.equal(matchesHomepageSection(movie, { id: 'man', ruleType: 'manual', movieIds: ['m1'] }), true);
  assert.equal(matchesHomepageSection(movie, { id: 'man2', ruleType: 'manual', movieIds: ['other'] }), false);
  assert.equal(matchesHomepageSection(movie, { id: 'custom-sec', ruleType: 'manual', movieIds: [] }), true);
});
