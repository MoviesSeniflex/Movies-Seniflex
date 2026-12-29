import test from 'node:test';
import assert from 'node:assert/strict';
import type { Actor, Movie } from '../types/movie';
import { verifyFirebaseIdToken } from '../../server/security';
import {
  REPORT_ISSUE_OPTIONS,
  computeRolePermissions,
  formatWatchHours,
  isAuthorizedOwnerEmail,
  resolvePlaybackSource,
  sanitizeSafeImageSrc,
  slugifyTitle,
  validateAdminMovieForm,
  validateDownloadUrlFormat,
  validateUserReportInput,
  validateVideoSourceUrlFormat,
} from './adminLogic';
import {
  buildRestoredMovieVideoRows,
  compareMoviesByNewest,
  filterMovies,
  getActorsByIndustry,
  getCleanMovieTitle,
  getMovieBreadcrumbRegion,
  getMovieRating,
  getMovieReleaseDate,
  getMoviesByActor,
  getMoviesForSection,
  getMoviesForSectionConfig,
  getRecommendedMovies,
  hasPlayableStreamUrl,
  isLegacyDemoMovie,
  normalizeCloudRuleType,
  normalizeCloudVideoQuality,
  normalizePortableUploadUrl,
  pruneWatchLaterIds,
  resolveDownloadTargetUrl,
  toggleWatchLaterId,
  validateActorInput,
  validateMovieInput,
} from './catalogLogic';

const TEST_ACTORS: Actor[] = [
  { id: 'act-srk', name: 'Shah Rukh Khan', industry: 'bollywood', avatarUrl: '/a.jpg', accentColor: '#f5b915', bio: '' },
  { id: 'act-ajay', name: 'Ajay Devgn', industry: 'bollywood', avatarUrl: '/b.jpg', accentColor: '#f5b915', bio: '' },
  { id: 'act-allu', name: 'Allu Arjun', industry: 'south', avatarUrl: '/c.jpg', accentColor: '#14b8a6', bio: '' },
];

const TEST_MOVIES: Movie[] = [
  {
    id: 'mov-drishyam-3',
    title: 'Drishyam 3: The Conclusion (Hindi)',
    languageLabel: 'Hindi',
    year: 2026,
    quality: 'HD',
    posterUrl: '/p1.jpg',
    sections: ['recently-added', 'bollywood'],
    categories: ['Bollywood', 'Thriller'],
    genres: ['Thriller', 'Crime'],
    cast: ['Ajay Devgn'],
    duration: '2h 25m',
    synopsis: 'A gripping thriller conclusion.',
    servers: { server1: '/videos/server-hd.mp4', server2: '', server3: '' },
    addedAt: 20261220,
  },
  {
    id: 'mov-itllu-arjuna',
    title: 'Itllu Arjuna (Telugu + Hindi)',
    languageLabel: 'Telugu + Hindi',
    year: 2026,
    quality: 'HD',
    posterUrl: '/p2.jpg',
    sections: ['recently-added', 'south-regional'],
    categories: ['South', 'Action'],
    genres: ['Action', 'Drama'],
    cast: ['Allu Arjun'],
    duration: '2h 35m',
    synopsis: 'High-voltage action drama.',
    servers: { server1: '/videos/server-hd.mp4', server2: '', server3: '' },
    addedAt: 20261219,
  },
  {
    id: 'mov-spiderman-brand-new-day',
    title: 'Spider-Man: Brand New Day (English + Hindi)',
    languageLabel: 'English + Hindi',
    year: 2026,
    quality: 'HD',
    posterUrl: '/p3.jpg',
    sections: ['recently-added', 'hollywood'],
    categories: ['Hollywood', 'Action', 'Sci-Fi'],
    genres: ['Action', 'Sci-Fi', 'Adventure'],
    cast: ['Tom Holland'],
    duration: '2h 20m',
    synopsis: 'Multiverse adventure.',
    servers: { server1: '/videos/server-hd.mp4', server2: '', server3: '' },
    addedAt: 20261218,
  },
  {
    id: 'mov-king',
    title: 'King (Hindi)',
    languageLabel: 'Hindi',
    year: 2026,
    quality: 'HD',
    posterUrl: '/p4.jpg',
    sections: ['recently-added', 'bollywood'],
    categories: ['Bollywood', 'Action'],
    genres: ['Action', 'Thriller'],
    cast: ['Shah Rukh Khan'],
    duration: '2h 30m',
    synopsis: 'An action thriller starring SRK.',
    servers: { server1: '/videos/server-hd.mp4', server2: '', server3: '' },
    addedAt: 20261217,
  },
  {
    id: 'mov-hero-rise',
    title: 'Hero Rise (English)',
    languageLabel: 'English',
    year: 2026,
    quality: 'HD',
    posterUrl: '/p5.jpg',
    sections: ['recently-added', 'hollywood'],
    categories: ['Hollywood', 'Action', 'Sci-Fi'],
    genres: ['Action', 'Sci-Fi'],
    cast: ['Ensemble'],
    duration: '2h 05m',
    synopsis: 'Sci-fi action feature.',
    servers: { server1: '/videos/server-hd.mp4', server2: '', server3: '' },
    addedAt: 20261216,
  },
  {
    id: 'mov-night-chase',
    title: 'Night Chase (Hindi)',
    languageLabel: 'Hindi',
    year: 2026,
    quality: 'HD',
    posterUrl: '/p6.jpg',
    sections: ['recently-added', 'bollywood'],
    categories: ['Bollywood', 'Action'],
    genres: ['Action', 'Crime'],
    cast: ['Ensemble'],
    duration: '1h 58m',
    synopsis: 'Fast-paced action.',
    servers: { server1: '/videos/server-hd.mp4', server2: '', server3: '' },
    addedAt: 20261215,
  },
  {
    id: 'mov-echo-city',
    title: 'Echo City (English)',
    languageLabel: 'English',
    year: 2026,
    quality: 'HD',
    posterUrl: '/p7.jpg',
    sections: ['recently-added', 'hollywood'],
    categories: ['Hollywood', 'Sci-Fi'],
    genres: ['Sci-Fi', 'Mystery'],
    cast: ['Ensemble'],
    duration: '2h 10m',
    synopsis: 'Cyber mystery.',
    servers: { server1: '/videos/server-hd.mp4', server2: '', server3: '' },
    addedAt: 20261214,
  },
];

test('fixture actors split cleanly by industry', () => {
  const bollywood = getActorsByIndustry(TEST_ACTORS, 'bollywood');
  const south = getActorsByIndustry(TEST_ACTORS, 'south');
  assert.equal(bollywood.length, 2);
  assert.equal(south.length, 1);
});

test('filterMovies searches by title, cast, genre, and language', () => {
  const byTitle = filterMovies(TEST_MOVIES, 'Drishyam', null);
  assert.equal(byTitle.length, 1);
  assert.equal(byTitle[0].title, 'Drishyam 3: The Conclusion (Hindi)');

  const byCast = filterMovies(TEST_MOVIES, 'Allu Arjun', null);
  assert.ok(byCast.some((m) => m.id === 'mov-itllu-arjuna'));

  const byCategory = filterMovies(TEST_MOVIES, '', 'Action');
  assert.ok(byCategory.length >= 4);
  assert.ok(byCategory.every((m) => m.categories.includes('Action') || m.genres.includes('Action')));

  const combined = filterMovies(TEST_MOVIES, 'Spider-Man', 'Sci-Fi');
  assert.equal(combined.length, 1);
});

test('getMoviesForSection and getMoviesByActor return expected entries', () => {
  const recent = getMoviesForSection(TEST_MOVIES, 'recently-added');
  assert.ok(recent.length >= 6);

  const srkMovies = getMoviesByActor(TEST_MOVIES, 'Shah Rukh Khan');
  assert.ok(srkMovies.length >= 1);
});

test('getRecommendedMovies excludes current movie and ranks related items higher', () => {
  const spiderman = TEST_MOVIES.find((m) => m.id === 'mov-spiderman-brand-new-day')!;
  const recs = getRecommendedMovies(TEST_MOVIES, spiderman, 6);
  assert.equal(recs.length, 6);
  assert.ok(!recs.some((m) => m.id === spiderman.id));
});

test('toggleWatchLaterId adds and removes cleanly', () => {
  const added = toggleWatchLaterId([], 'mov-john-doe');
  assert.deepEqual(added, ['mov-john-doe']);
  const removed = toggleWatchLaterId(added, 'mov-john-doe');
  assert.deepEqual(removed, []);
});

test('pruneWatchLaterIds drops deleted movie IDs while preserving live order', () => {
  const pruned = pruneWatchLaterIds(
    ['mov-deleted-1', 'mov-john-doe', 'mov-deleted-2', 'mov-itllu-arjuna'],
    [{ id: 'mov-john-doe' }, { id: 'mov-itllu-arjuna' }]
  );
  assert.deepEqual(pruned, ['mov-john-doe', 'mov-itllu-arjuna']);
});

test('form validators enforce required inputs', () => {
  assert.equal(
    validateMovieInput({ title: '', year: 2026, quality: 'HD', languageLabel: 'Hindi' }),
    'Movie title is required.'
  );
  assert.equal(
    validateMovieInput({ title: 'Test', year: 1800, quality: 'HD', languageLabel: 'Hindi' }),
    'Release year must be between 1900 and 2100.'
  );
  assert.equal(
    validateMovieInput({ title: 'Test', year: 2026, quality: 'HD', languageLabel: 'Hindi' }),
    null
  );

  assert.equal(validateActorInput({ name: '   ' }), 'Actor name is required.');
  assert.equal(validateActorInput({ name: 'Alia Bhatt' }), null);
});

test('watch page display helpers format title, date, rating, and breadcrumb cleanly', () => {
  assert.equal(getCleanMovieTitle('John Doe (Hindi + Multi)'), 'John Doe');
  assert.equal(getCleanMovieTitle('Plain Title'), 'Plain Title');

  assert.equal(
    getMovieReleaseDate({ addedAt: 20260418, year: 2026 }),
    '18 Apr 2026'
  );
  assert.equal(
    getMovieReleaseDate({ addedAt: 20260418, year: 2026, releasedDate: '13 Nov 2026' }),
    '13 Nov 2026'
  );

  assert.equal(getMovieRating({ id: 'mov-john-doe', quality: 'HD' }), '8.9');
  assert.deepEqual(
    getMovieBreadcrumbRegion({ sections: ['south-regional'], categories: ['South'] }),
    { label: 'south', categoryFilter: 'South' }
  );
  assert.deepEqual(
    getMovieBreadcrumbRegion({ sections: ['bollywood'], categories: ['Bollywood'] }),
    { label: 'bollywood', categoryFilter: 'Bollywood' }
  );
});

test('adminLogic validates movies, stream URLs, RBAC roles, and safe image sources', () => {
  assert.equal(slugifyTitle('Spider-Man: Brand New Day!'), 'spider-man-brand-new-day');

  assert.equal(validateVideoSourceUrlFormat('/videos/server-hd.mp4'), null);
  assert.equal(validateVideoSourceUrlFormat('https://cdn.example.com/stream/playlist.m3u8'), null);
  assert.ok(validateVideoSourceUrlFormat('https://drive.google.com/file/d/abc/view')?.includes('Cloud share page'));
  assert.ok(validateVideoSourceUrlFormat('javascript:alert(1)')?.includes('Only HTTP/HTTPS'));
  assert.ok(validateVideoSourceUrlFormat('/videos/../secret.txt')?.includes('Invalid local video path'));

  assert.equal(validateDownloadUrlFormat('https://drive.google.com/file/d/abc/view'), null);
  assert.equal(validateDownloadUrlFormat('/videos/server-hd.mp4'), null);
  assert.ok(validateDownloadUrlFormat('javascript:alert(1)')?.includes('Only HTTP/HTTPS'));
  assert.ok(validateDownloadUrlFormat('/videos/../secret.txt')?.includes('Invalid local download path'));

  assert.equal(
    validateAdminMovieForm({
      title: 'Echoes of Midnight',
      releaseYear: 2026,
      languageLabel: 'Hindi + English',
      imdbRating: '8.7',
      mp4Url: '/videos/server-hd.mp4',
      hlsUrl: '',
      downloadUrl: 'https://cdn.example.com/echoes-1080p.mp4',
    }),
    null
  );
  assert.ok(
    validateAdminMovieForm({
      title: 'Echoes',
      releaseYear: 2026,
      languageLabel: 'Hindi',
      imdbRating: '12',
      mp4Url: '',
      hlsUrl: '',
    })?.includes('IMDb Rating')
  );

  const superPerms = computeRolePermissions('super_admin');
  const managerPerms = computeRolePermissions('content_manager');
  const modPerms = computeRolePermissions('moderator');
  assert.equal(superPerms.canManageAdminsAndSettings, true);
  assert.equal(managerPerms.canManageMovies, true);
  assert.equal(managerPerms.canManageAdminsAndSettings, false);
  assert.equal(modPerms.canModerateUsersAndComments, true);
  assert.equal(modPerms.canManageMovies, false);

  assert.equal(formatWatchHours(45), '45m');
  assert.equal(formatWatchHours(150), '2.5h');
  assert.equal(sanitizeSafeImageSrc('javascript:alert(1)', '/fallback.png'), '/fallback.png');
  assert.equal(sanitizeSafeImageSrc('https://cdn.example.com/poster.jpg'), 'https://cdn.example.com/poster.jpg');

  assert.deepEqual(resolvePlaybackSource('/videos/server-hd.mp4').mode, 'mp4');
  assert.deepEqual(resolvePlaybackSource('https://cdn.example.com/live/master.m3u8').mode, 'hls');
  assert.deepEqual(
    resolvePlaybackSource('https://www.moviesbazar.video/watch/movie/avengers-doomsday/21357150?play=true').mode,
    'iframe'
  );
  assert.equal(
    resolvePlaybackSource('https://www.youtube.com/watch?v=dQw4w9WgXcQ').src,
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&iv_load_policy=3&cc_load_policy=0&playsinline=1'
  );
  assert.equal(
    resolvePlaybackSource('https://www.youtube.com/watch?v=dQw4w9WgXcQ').youtubeVideoId,
    'dQw4w9WgXcQ'
  );
  assert.equal(
    resolvePlaybackSource('https://youtu.be/rC-kbRanJQ0').youtubeVideoId,
    'rC-kbRanJQ0'
  );
  assert.equal(
    resolvePlaybackSource('https://www.youtube.com/shorts/abcDEF12345').youtubeVideoId,
    'abcDEF12345'
  );
  assert.equal(
    resolvePlaybackSource('https://drive.google.com/file/d/1AbCDefGhi/view').src,
    'https://drive.google.com/file/d/1AbCDefGhi/preview'
  );
  assert.equal(resolvePlaybackSource('javascript:alert(1)').mode, 'invalid');
});

test('validateUserReportInput enforces issue/description and optional email validation', () => {
  assert.deepEqual(Array.from(REPORT_ISSUE_OPTIONS), [
    'Video not playing',
    'Audio not working',
    'Image not showing',
    'Share not working',
  ]);
  assert.ok(validateUserReportInput({ issues: [], details: '   ', email: '' }));
  assert.equal(
    validateUserReportInput({ issues: ['Video not playing'], details: '', email: '' }),
    null
  );
  assert.equal(
    validateUserReportInput({ issues: [], details: 'Audio lags at 12:00', email: 'viewer@example.com' }),
    null
  );
  assert.ok(
    validateUserReportInput({
      issues: ['Audio not working'],
      details: '',
      email: 'not-an-email',
    })?.includes('valid email')
  );
});

test('isAuthorizedOwnerEmail only permits the configured site owner account', () => {
  assert.equal(isAuthorizedOwnerEmail('aronoroy50255@gmail.com'), true);
  assert.equal(isAuthorizedOwnerEmail('  ARONOROY50255@GMAIL.COM  '), true);
  assert.equal(isAuthorizedOwnerEmail('otheruser@gmail.com'), false);
  assert.equal(isAuthorizedOwnerEmail(''), false);
  assert.equal(isAuthorizedOwnerEmail(null), false);
});

test('hasPlayableStreamUrl and section config support download-only and manual curation', () => {
  const baseMovie = TEST_MOVIES[0];
  const dlOnlyMovie = {
    ...baseMovie,
    id: 'mov-dl-only-test',
    title: 'Download Only Feature',
    servers: { server1: '', server2: '', server3: '' },
    downloadLinks: [{ label: 'Server 1 - 1080p', quality: '1080p', url: 'https://example.com/file.mp4' }],
  };
  const streamMovie = {
    ...baseMovie,
    id: 'mov-stream-test',
    title: 'Streamable Feature',
    servers: { server1: 'https://example.com/play.mp4', server2: '', server3: '' },
  };

  assert.equal(hasPlayableStreamUrl(dlOnlyMovie), false);
  assert.equal(hasPlayableStreamUrl(streamMovie), true);

  const dlSection = getMoviesForSectionConfig([dlOnlyMovie, streamMovie], {
    id: 'dl-sec',
    title: 'Download Only',
    ruleType: 'download-only',
    ruleValue: '',
    sortOrder: 1,
    isActive: true,
  });
  assert.deepEqual(dlSection.map((m) => m.id), ['mov-dl-only-test']);

  const manualSection = getMoviesForSectionConfig([dlOnlyMovie, streamMovie], {
    id: 'man-sec',
    title: 'Curated Picks',
    ruleType: 'manual',
    ruleValue: '',
    movieIds: ['mov-stream-test', 'mov-missing'],
    sortOrder: 2,
    isActive: true,
  });
  assert.deepEqual(manualSection.map((m) => m.id), ['mov-stream-test']);
});

test('compareMoviesByNewest orders same-day additions newest-first by createdAt', () => {
  const older = {
    ...TEST_MOVIES[0],
    id: 'mov-older-same-day',
    addedAt: 20261221,
    createdAt: '2026-12-21 03:00:00',
  };
  const newer = {
    ...TEST_MOVIES[0],
    id: 'mov-newer-same-day',
    addedAt: 20261221,
    createdAt: '2026-12-21 04:15:00',
  };
  const nextDay = {
    ...TEST_MOVIES[0],
    id: 'mov-next-day',
    addedAt: 20261222,
    createdAt: '2026-12-22 01:00:00',
  };

  const sorted = [older, newer, nextDay].sort(compareMoviesByNewest);
  assert.deepEqual(
    sorted.map((m) => m.id),
    ['mov-next-day', 'mov-newer-same-day', 'mov-older-same-day']
  );
});

test('verifyFirebaseIdToken rejects empty, malformed, or misconfigured tokens', async () => {
  await assert.rejects(() => verifyFirebaseIdToken('', 'demo-project'));
  await assert.rejects(() => verifyFirebaseIdToken('not.a.jwt', ''));
  await assert.rejects(() => verifyFirebaseIdToken('invalid-token', 'demo-project'));
  const fakePayload = Buffer.from(
    JSON.stringify({ aud: 'other-project', iss: 'https://securetoken.google.com/other-project', sub: 'u1' })
  ).toString('base64url');
  const fakeHeader = Buffer.from(JSON.stringify({ alg: 'HS256', kid: 'fake' })).toString('base64url');
  await assert.rejects(() =>
    verifyFirebaseIdToken(`${fakeHeader}.${fakePayload}.sig`, 'demo-project')
  );
});

test('legacy demo detectors flag only old seeded IDs and preserve admin-added items', () => {
  assert.equal(
    isLegacyDemoMovie('mov-jailer-2', '/src/assets/images/poster_jailer_two_123.jpg'),
    true
  );
  assert.equal(
    isLegacyDemoMovie('mov-drishyam-3', '/src/assets/images/poster_drishyam_123.jpg'),
    true
  );
  assert.equal(
    isLegacyDemoMovie('mov-jailer-2', 'https://cdn.example.com/custom-poster.jpg'),
    false
  );
  assert.equal(
    isLegacyDemoMovie('mov-my-new-film-999', '/src/assets/images/poster_custom.jpg'),
    false
  );
});

test('custom category, genre, and manual sections include movies assigned via movie.sections', () => {
  const movie = {
    ...TEST_MOVIES[0],
    id: 'mov-custom-assigned',
    sections: ['recently-added', 'sec-llllll', 'sec-manual'],
    categories: ['Movies'],
    genres: ['Drama'],
  };
  const catSection = getMoviesForSectionConfig([movie], {
    id: 'sec-llllll',
    title: 'LLLLLL',
    ruleType: 'category',
    ruleValue: '',
    sortOrder: 10,
    isActive: true,
  });
  assert.deepEqual(catSection.map((m) => m.id), ['mov-custom-assigned']);

  const manualSection = getMoviesForSectionConfig([movie], {
    id: 'sec-manual',
    title: 'Manual Pick',
    ruleType: 'manual',
    ruleValue: '',
    movieIds: [],
    sortOrder: 11,
    isActive: true,
  });
  assert.deepEqual(manualSection.map((m) => m.id), ['mov-custom-assigned']);
});

test('buildRestoredMovieVideoRows is idempotent for download-only, stream-only, and HLS movies', () => {
  const dlOnly = buildRestoredMovieVideoRows({
    movieId: 'mov-ramayan-1',
    server1: '',
    downloadLinks: [
      { videoId: 'vid-dl-1', label: '1080p Download', quality: '1080p', url: 'https://example.com/a.mp4' },
      { videoId: '', label: '720p Download', quality: 'HD', url: 'https://example.com/b.mp4' },
    ],
  });
  assert.equal(dlOnly.length, 2);
  assert.equal(dlOnly[0].id, 'vid-dl-1');
  assert.equal(dlOnly[0].mp4Url, '');
  assert.equal(dlOnly[0].hlsUrl, '');
  assert.equal(dlOnly[0].isPrimary, 1);
  assert.equal(dlOnly[1].id, 'vid-mov-ramayan-1-dl2');
  assert.equal(dlOnly[1].quality, '720p');
  assert.equal(dlOnly[1].isPrimary, 0);

  // Calling twice produces identical deterministic IDs
  const dlOnlyAgain = buildRestoredMovieVideoRows({
    movieId: 'mov-ramayan-1',
    server1: '',
    downloadLinks: [
      { videoId: 'vid-dl-1', label: '1080p Download', quality: '1080p', url: 'https://example.com/a.mp4' },
      { videoId: '', label: '720p Download', quality: 'HD', url: 'https://example.com/b.mp4' },
    ],
  });
  assert.deepEqual(dlOnlyAgain, dlOnly);

  const streamOnly = buildRestoredMovieVideoRows({
    movieId: 'mov-udi-udi',
    server1: 'https://youtu.be/rC-kbRanJQ0',
    downloadLinks: [],
  });
  assert.equal(streamOnly.length, 1);
  assert.equal(streamOnly[0].id, 'vid-mov-udi-udi-s1');
  assert.equal(streamOnly[0].mp4Url, 'https://youtu.be/rC-kbRanJQ0');
  assert.equal(streamOnly[0].downloadUrl, '');
  assert.equal(streamOnly[0].isPrimary, 1);

  const hlsPlusDl = buildRestoredMovieVideoRows({
    movieId: 'mov-hls-1',
    server1: 'https://cdn.example.com/stream/index.m3u8',
    downloadLinks: [
      { videoId: 'vid-combo', label: 'Server 1', quality: '720p', url: 'https://cdn.example.com/file.mp4' },
    ],
  });
  assert.equal(hlsPlusDl.length, 1);
  assert.equal(hlsPlusDl[0].id, 'vid-combo');
  assert.equal(hlsPlusDl[0].hlsUrl, 'https://cdn.example.com/stream/index.m3u8');
  assert.equal(hlsPlusDl[0].mp4Url, '');
  assert.equal(hlsPlusDl[0].downloadUrl, 'https://cdn.example.com/file.mp4');

  assert.equal(normalizeCloudVideoQuality('720P'), '720p');
  assert.equal(normalizeCloudVideoQuality('4K', '1080p'), '1080p');
  assert.equal(normalizeCloudRuleType('download-only'), 'download-only');
  assert.equal(normalizeCloudRuleType('unknown-rule'), 'section');
});

test('normalizePortableUploadUrl and resolveDownloadTargetUrl keep links portable and direct', () => {
  assert.equal(
    normalizePortableUploadUrl('https://ais-dev-2ejrocm6mpxb6nu6ypmbwe-859303501427.asia-southeast1.run.app/api/uploads/img-897bde4dfc39'),
    '/api/uploads/img-897bde4dfc39'
  );
  assert.equal(
    normalizePortableUploadUrl('/api/uploads/img-897BDE4DFC39'),
    '/api/uploads/img-897bde4dfc39'
  );
  assert.equal(
    normalizePortableUploadUrl('https://image.tmdb.org/t/p/w300/abc.jpg'),
    'https://image.tmdb.org/t/p/w300/abc.jpg'
  );

  const ext = resolveDownloadTargetUrl('https://pixeldrain.dev/u/rpGT1msF');
  assert.deepEqual(ext, {
    href: 'https://pixeldrain.dev/u/rpGT1msF',
    isExternal: true,
    isLocalVideo: false,
    hostLabel: 'pixeldrain.dev',
  });

  const local = resolveDownloadTargetUrl('/videos/server-hd.mp4');
  assert.deepEqual(local, {
    href: '/videos/server-hd.mp4',
    isExternal: false,
    isLocalVideo: true,
    hostLabel: '',
  });
});

test('getMoviesForSectionConfig shows pinned movieIds first across all rule types without duplicates', () => {
  const mk = (id: string, addedAt: number, categories: string[], sections: string[]) => ({
    id,
    title: id,
    languageLabel: 'Hindi',
    year: 2026,
    quality: 'HD' as const,
    posterUrl: '',
    sections,
    categories,
    genres: ['Action'],
    cast: [],
    duration: '2h',
    synopsis: '',
    servers: { server1: 'https://cdn.example.com/a.mp4', server2: '', server3: '' },
    addedAt,
  });

  const m1 = mk('m1', 20261201, ['Bollywood'], ['bollywood']);
  const m2 = mk('m2', 20261203, ['Bollywood'], ['bollywood']);
  const m3 = mk('m3', 20261202, ['Hollywood'], ['hollywood']);

  const allRecentPinned = getMoviesForSectionConfig([m1, m2, m3], {
    id: 'recent',
    title: 'Recently Added',
    ruleType: 'all-recent',
    ruleValue: '',
    movieIds: ['m1', 'missing-id', 'm1', 'm3'],
    sortOrder: 1,
    isActive: true,
  });
  assert.deepEqual(allRecentPinned.map((m) => m.id), ['m1', 'm3', 'm2']);

  const categoryPinned = getMoviesForSectionConfig([m1, m2, m3], {
    id: 'bolly',
    title: 'Bollywood',
    ruleType: 'category',
    ruleValue: 'Bollywood',
    movieIds: ['m1'],
    sortOrder: 2,
    isActive: true,
  });
  assert.deepEqual(categoryPinned.map((m) => m.id), ['m1', 'm2']);

  const crossSectionPinned = getMoviesForSectionConfig([m1, m2, m3], {
    id: 'bolly-sec',
    title: 'Bollywood Section',
    ruleType: 'section',
    ruleValue: 'bollywood',
    movieIds: ['m3', 'm1'],
    sortOrder: 3,
    isActive: true,
  });
  assert.deepEqual(crossSectionPinned.map((m) => m.id), ['m3', 'm1', 'm2']);
});



