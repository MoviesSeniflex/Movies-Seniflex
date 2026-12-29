import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  OWNER_FIREBASE_EMAIL,
} from './firebase';
import type {
  AdItem,
  AdPlacementKey,
  AdType,
  AdminHomepageSection,
  AdminMovieItem,
  CategoryItem,
  GenreItem,
  SiteSettings,
} from '../types/admin';
import type { Actor, HomepageSectionConfig, Movie } from '../types/movie';
import {
  compareMoviesByNewest,
  isLegacyDemoMovie,
  isRemovedLegacySection,
} from '../utils/catalogLogic';
import {
  buildMovieCloudFields,
  normalizeCloudQuality,
  normalizeUrlForCloud,
  safeCloudId,
  safeStr,
  safeStringList,
} from '../utils/movieCloudPayload';

export { safeCloudId, buildMovieCloudFields };

const CLOUD_META_DOC_ID = 'catalog_cloud_meta';

const PUBLIC_SETTING_KEYS = new Set<string>([
  'site_name',
  'site_tagline',
  'site_logo',
  'site_favicon',
  'site_description',
  'theme_accent',
  'theme_secondary',
  'homepage_hero_title',
  'homepage_featured_enabled',
  'social_youtube',
  'social_github',
  'social_instagram',
  'social_facebook',
  'social_telegram',
  'social_email',
  'social_linkedin',
  'seo_keywords',
  'seo_og_image',
  'maintenance_mode',
  'maintenance_message',
  'ads_enabled',
  'ads_interval_seconds',
  'ads_initial_delay_seconds',
  'ads_max_per_session',
  'ads_placements',
]);

export function isCloudOwnerConnected(): boolean {
  const user = auth.currentUser;
  return Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      user.email.toLowerCase() === OWNER_FIREBASE_EMAIL
  );
}

/**
 * Waits for Firebase Auth to finish restoring its persisted session before
 * deciding whether Cloud Sync is connected (prevents race conditions right
 * after opening/reloading the Admin Panel).
 */
export async function waitForCloudOwnerConnection(timeoutMs = 2500): Promise<boolean> {
  if (isCloudOwnerConnected()) return true;
  if (typeof auth.authStateReady === 'function') {
    try {
      await Promise.race([
        auth.authStateReady(),
        new Promise<void>((resolve) => {
          setTimeout(resolve, timeoutMs);
        }),
      ]);
    } catch {
      // Fall through to currentUser check
    }
  }
  return isCloudOwnerConnected();
}

function requireVerifiedOwnerUid(): string {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || user.email?.toLowerCase() !== OWNER_FIREBASE_EMAIL) {
    throw new Error('Connect your owner Google account to sync catalog changes across all devices.');
  }
  return user.uid;
}

export async function saveMediaAssetToCloud(input: {
  id: string;
  mimeType: string;
  filename: string;
  dataUrl: string;
  byteSize: number;
}): Promise<void> {
  const uid = requireVerifiedOwnerUid();
  const assetId = safeStr(input.id, 64).toLowerCase();
  if (!/^img-[a-f0-9]{12}$/.test(assetId)) {
    throw new Error('Invalid image asset ID.');
  }
  const allowedMimes = new Set(['image/webp', 'image/jpeg', 'image/png', 'image/gif']);
  const mimeType = allowedMimes.has(input.mimeType.toLowerCase())
    ? input.mimeType.toLowerCase()
    : 'image/webp';
  const safeName = safeStr(input.filename || 'upload.webp', 120);
  if (input.dataUrl.length > 750000) {
    throw new Error('Image is too large for permanent Cloud storage. Please choose a smaller image.');
  }
  const safeByteSize = Math.max(1, Math.min(550000, Math.round(Number(input.byteSize) || 1)));
  const path = `mediaAssets/${assetId}`;
  try {
    await setDoc(doc(db, 'mediaAssets', assetId), {
      assetId,
      mimeType,
      filename: safeName,
      dataUrl: input.dataUrl,
      byteSize: safeByteSize,
      ownerUid: uid,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteMediaAssetFromCloud(assetId: string): Promise<void> {
  if (!isCloudOwnerConnected()) return;
  const cleanId = safeStr(assetId, 64).toLowerCase();
  if (!/^img-[a-f0-9]{12}$/.test(cleanId)) return;
  try {
    await deleteDoc(doc(db, 'mediaAssets', cleanId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `mediaAssets/${cleanId}`);
  }
}

function normalizeRuleType(
  raw: unknown
): HomepageSectionConfig['ruleType'] {
  const r = String(raw || 'section');
  if (
    r === 'section' ||
    r === 'category' ||
    r === 'genre' ||
    r === 'manual' ||
    r === 'all-recent' ||
    r === 'download-only'
  ) {
    return r;
  }
  return 'section';
}

function mapCloudMovieDoc(id: string, data: Record<string, unknown>): Movie {
  const createdTs = data.createdAt instanceof Timestamp ? data.createdAt.toDate().toISOString() : undefined;
  const rawDownloads = Array.isArray(data.downloadLinks) ? data.downloadLinks : [];
  const downloadLinks = rawDownloads
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      videoId: safeStr(item.videoId || '', 120),
      label: safeStr(item.label || 'Download', 120),
      quality: safeStr(item.quality || 'HD', 40),
      url: safeStr(item.url || '', 1000),
    }))
    .filter((d) => d.url.length > 0);

  return {
    id: safeStr(data.movieId || id, 128),
    title: safeStr(data.title || 'Untitled', 200),
    languageLabel: safeStr(data.languageLabel || '', 100),
    year: Number(data.year || 2026),
    quality: normalizeCloudQuality(data.quality),
    posterUrl: normalizeUrlForCloud(data.posterUrl),
    sections: Array.isArray(data.sections) ? data.sections.map(String) : ['recently-added'],
    categories: Array.isArray(data.categories) ? data.categories.map(String) : ['Movies'],
    genres: Array.isArray(data.genres) ? data.genres.map(String) : ['Drama'],
    cast: Array.isArray(data.cast) ? data.cast.map(String) : [],
    duration: safeStr(data.duration || '', 60),
    synopsis: safeStr(data.synopsis || '', 2500),
    servers: {
      server1: safeStr(data.server1 || '', 1000),
      server2: safeStr(data.server2 || '', 1000),
      server3: safeStr(data.server3 || '', 1000),
    },
    downloadLinks,
    addedAt: Number(data.addedAt || 0),
    createdAt: createdTs,
    rating: typeof data.rating === 'number' ? data.rating : undefined,
    releasedDate: typeof data.releasedDate === 'string' && data.releasedDate ? data.releasedDate : undefined,
  };
}

async function upsertCatalogDoc(
  collectionName: string,
  rawId: string,
  idFieldName: string,
  mutableFields: Record<string, unknown>
): Promise<void> {
  const uid = requireVerifiedOwnerUid();
  const docId = safeCloudId(rawId, `${collectionName}_${Date.now()}`);
  const ref = doc(db, collectionName, docId);
  const path = `${collectionName}/${docId}`;
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        ...mutableFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        [idFieldName]: docId,
        ...mutableFields,
        ownerUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function isCloudCatalogInitialized(): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'siteSettings', CLOUD_META_DOC_ID));
    return snap.exists();
  } catch {
    return false;
  }
}

export interface CloudCatalogRestorePayload {
  movies: Array<Record<string, unknown>>;
  sections: Array<Record<string, unknown>>;
  actors: Array<Record<string, unknown>>;
  categories: Array<Record<string, unknown>>;
  genres: Array<Record<string, unknown>>;
  ads: Array<Record<string, unknown>>;
  settings: Record<string, string>;
}

export async function fetchFullCatalogFromCloud(): Promise<CloudCatalogRestorePayload> {
  requireVerifiedOwnerUid();
  try {
    const [movieSnap, sectionSnap, actorSnap, categorySnap, genreSnap, settingSnap, adsSnap] =
      await Promise.all([
        getDocs(query(collection(db, 'movies'), limit(500))),
        getDocs(query(collection(db, 'homepageSections'), limit(100))),
        getDocs(query(collection(db, 'actors'), limit(200))),
        getDocs(query(collection(db, 'categories'), limit(100))),
        getDocs(query(collection(db, 'genres'), limit(100))),
        getDocs(query(collection(db, 'siteSettings'), limit(100))),
        getDocs(query(collection(db, 'ads'), limit(100))),
      ]);

    const movies: Array<Record<string, unknown>> = movieSnap.docs
      .map((d) => {
        const data = d.data();
        const mapped = mapCloudMovieDoc(d.id, data);
        if (isLegacyDemoMovie(mapped.id, mapped.posterUrl)) return null;
        return {
          ...mapped,
          publishStatus: data.publishStatus === 'draft' ? 'draft' : 'published',
        } as Record<string, unknown>;
      })
      .filter((item): item is Record<string, unknown> => item !== null);

    const sections: Array<Record<string, unknown>> = sectionSnap.docs
      .map((d): Record<string, unknown> | null => {
        const data = d.data();
        const id = safeStr(data.sectionId || d.id, 128);
        if (isRemovedLegacySection(id)) return null;
        return {
          id,
          title: safeStr(data.title || 'Section', 120),
          subtitle: safeStr(data.subtitle || '', 200),
          ruleType: normalizeRuleType(data.ruleType),
          ruleValue: safeStr(data.ruleValue || '', 120),
          movieIds: Array.isArray(data.movieIds) ? data.movieIds.map(String) : [],
          sortOrder: Number(data.sortOrder || 0),
          isActive: data.isActive !== false,
        };
      })
      .filter((item): item is Record<string, unknown> => item !== null)
      .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));

    const actors: Array<Record<string, unknown>> = actorSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: safeStr(data.actorId || d.id, 128),
        name: safeStr(data.name || 'Actor', 120),
        industry: data.industry === 'south' ? 'south' : 'bollywood',
        avatarUrl: safeStr(data.avatarUrl || '', 1000),
        accentColor: safeStr(data.accentColor || '#14b8a6', 40),
        bio: safeStr(data.bio || '', 1000),
      };
    });

    const categories: Array<Record<string, unknown>> = categorySnap.docs.map((d) => {
      const data = d.data();
      return {
        id: safeStr(data.categoryId || d.id, 128),
        name: safeStr(data.name || '', 80),
        slug: safeStr(data.slug || '', 100),
        description: safeStr(data.description || '', 240),
        sortOrder: Number(data.sortOrder || 0),
        isActive: data.isActive !== false,
      };
    }).filter((c) => String(c.name).length > 0);

    const genres: Array<Record<string, unknown>> = genreSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: safeStr(data.genreId || d.id, 128),
        name: safeStr(data.name || '', 80),
        slug: safeStr(data.slug || '', 100),
        description: safeStr(data.description || '', 240),
        isActive: data.isActive !== false,
      };
    }).filter((g) => String(g.name).length > 0);

    const settings: Record<string, string> = {};
    settingSnap.docs.forEach((d) => {
      if (d.id === CLOUD_META_DOC_ID) return;
      if (!PUBLIC_SETTING_KEYS.has(d.id)) return;
      const data = d.data();
      if (typeof data.settingValue === 'string') {
        settings[d.id] = data.settingValue;
      }
    });

    const ads: Array<Record<string, unknown>> = adsSnap.docs
      .map((d) => {
        const data = d.data();
        const adType = data.adType === 'image' || data.adType === 'embed' ? data.adType : 'link';
        return {
          id: safeStr(data.adId || d.id, 128),
          title: safeStr(data.title || 'Ad', 120),
          adType,
          targetUrl: normalizeUrlForCloud(data.targetUrl),
          imageUrl: normalizeUrlForCloud(data.imageUrl),
          htmlCode: String(data.htmlCode || '').slice(0, 10000),
          durationSeconds: Math.max(0, Math.min(120, Math.round(Number(data.durationSeconds ?? 5)))),
          sortOrder: Math.max(0, Math.min(10000, Math.round(Number(data.sortOrder ?? 0)))),
          isActive: data.isActive !== false,
          placements: Array.isArray(data.placements) ? data.placements.map(String) : [],
        };
      })
      .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));

    return { movies, sections, actors, categories, genres, ads, settings };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'movies');
  }
}

export async function purgeLegacyDemoCatalogFromCloud(): Promise<{
  deletedMovies: number;
  deletedSections: number;
}> {
  requireVerifiedOwnerUid();
  let deletedMovies = 0;
  let deletedSections = 0;
  try {
    const [movieSnap, sectionSnap] = await Promise.all([
      getDocs(query(collection(db, 'movies'), limit(500))),
      getDocs(query(collection(db, 'homepageSections'), limit(100))),
    ]);

    const batch = writeBatch(db);
    movieSnap.forEach((d) => {
      const data = d.data();
      if (isLegacyDemoMovie(String(data.movieId || d.id), String(data.posterUrl || ''))) {
        batch.delete(d.ref);
        deletedMovies += 1;
      }
    });
    sectionSnap.forEach((d) => {
      const data = d.data();
      if (isRemovedLegacySection(String(data.sectionId || d.id))) {
        batch.delete(d.ref);
        deletedSections += 1;
      }
    });

    if (deletedMovies > 0 || deletedSections > 0) {
      await batch.commit();
      await touchCloudMeta();
    }
    return { deletedMovies, deletedSections };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'homepageSections');
  }
}

export async function syncMovieToCloud(movie: AdminMovieItem): Promise<boolean> {
  if (!(await waitForCloudOwnerConnection())) return false;
  const fields = buildMovieCloudFields(movie);
  await upsertCatalogDoc('movies', movie.id, 'movieId', fields);
  await touchCloudMeta();
  return true;
}

export async function syncMoviesBatchToCloud(movies: AdminMovieItem[]): Promise<number> {
  if (movies.length === 0) return 0;
  if (!(await waitForCloudOwnerConnection())) return 0;
  const uid = requireVerifiedOwnerUid();
  try {
    const synced = await batchUpsertCollection(
      'movies',
      'movieId',
      movies.slice(0, 500).map((m) => ({
        id: m.id,
        fields: buildMovieCloudFields(m),
      })),
      uid
    );
    await touchCloudMeta();
    return synced;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'movies');
  }
}

export async function deleteMovieFromCloud(movieId: string): Promise<void> {
  if (!isCloudOwnerConnected()) return;
  const docId = safeCloudId(movieId, movieId);
  const path = `movies/${docId}`;
  try {
    await deleteDoc(doc(db, 'movies', docId));
    await touchCloudMeta();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function syncMoviesBulkStatusToCloud(
  movieIds: string[],
  publishStatus: 'published' | 'draft'
): Promise<number> {
  if (movieIds.length === 0) return 0;
  if (!(await waitForCloudOwnerConnection())) return 0;
  const uniqueIds = Array.from(new Set(movieIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return 0;
  try {
    let updated = 0;
    for (let i = 0; i < uniqueIds.length; i += 200) {
      const chunk = uniqueIds.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const id of chunk) {
        const docId = safeCloudId(id, id);
        batch.update(doc(db, 'movies', docId), {
          publishStatus,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      updated += chunk.length;
    }
    await touchCloudMeta();
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'movies');
  }
}

export async function deleteMoviesBulkFromCloud(movieIds: string[]): Promise<number> {
  if (movieIds.length === 0) return 0;
  if (!(await waitForCloudOwnerConnection())) return 0;
  const uniqueIds = Array.from(new Set(movieIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return 0;
  try {
    let deleted = 0;
    for (let i = 0; i < uniqueIds.length; i += 200) {
      const chunk = uniqueIds.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const id of chunk) {
        const docId = safeCloudId(id, id);
        batch.delete(doc(db, 'movies', docId));
      }
      await batch.commit();
      deleted += chunk.length;
    }
    await touchCloudMeta();
    return deleted;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'movies');
  }
}

export async function syncSectionToCloud(section: AdminHomepageSection): Promise<void> {
  if (!isCloudOwnerConnected()) return;
  await upsertCatalogDoc('homepageSections', section.id, 'sectionId', {
    title: safeStr(section.title || 'Section', 120),
    subtitle: safeStr(section.subtitle || '', 200),
    ruleType: normalizeRuleType(section.ruleType),
    ruleValue: safeStr(section.ruleValue || '', 120),
    movieIds: safeStringList(section.movieIds, 100, 128),
    sortOrder: Math.max(0, Math.min(10000, Math.round(Number(section.sortOrder) || 0))),
    isActive: Boolean(section.isActive),
  });
  await touchCloudMeta();
}

export async function deleteSectionFromCloud(sectionId: string): Promise<void> {
  if (!isCloudOwnerConnected()) return;
  const docId = safeCloudId(sectionId, sectionId);
  try {
    await deleteDoc(doc(db, 'homepageSections', docId));
    await touchCloudMeta();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `homepageSections/${docId}`);
  }
}

export async function syncAdToCloud(ad: AdItem): Promise<void> {
  if (!isCloudOwnerConnected()) return;
  const adType: AdType = ad.adType === 'image' || ad.adType === 'embed' ? ad.adType : 'link';
  await upsertCatalogDoc('ads', ad.id, 'adId', {
    title: safeStr(ad.title || 'Ad', 120),
    adType,
    targetUrl: normalizeUrlForCloud(ad.targetUrl),
    imageUrl: normalizeUrlForCloud(ad.imageUrl),
    htmlCode: String(ad.htmlCode || '').slice(0, 10000),
    durationSeconds: Math.max(0, Math.min(120, Math.round(Number(ad.durationSeconds ?? 5)))),
    sortOrder: Math.max(0, Math.min(10000, Math.round(Number(ad.sortOrder ?? 0)))),
    isActive: Boolean(ad.isActive),
    placements: safeStringList(ad.placements, 15, 40),
  });
  await touchCloudMeta();
}

export async function deleteAdFromCloud(adId: string): Promise<void> {
  if (!isCloudOwnerConnected()) return;
  const docId = safeCloudId(adId, adId);
  try {
    await deleteDoc(doc(db, 'ads', docId));
    await touchCloudMeta();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `ads/${docId}`);
  }
}

export async function syncCategoryToCloud(cat: CategoryItem): Promise<void> {
  if (!isCloudOwnerConnected()) return;
  await upsertCatalogDoc('categories', cat.id, 'categoryId', {
    name: safeStr(cat.name || 'Category', 80),
    slug: safeStr(cat.slug || '', 100),
    description: safeStr(cat.description || '', 240),
    sortOrder: Math.max(0, Math.min(10000, Math.round(Number(cat.sortOrder) || 0))),
    isActive: Boolean(cat.isActive),
  });
  await touchCloudMeta();
}

export async function deleteCategoryFromCloud(categoryId: string): Promise<void> {
  if (!isCloudOwnerConnected()) return;
  const docId = safeCloudId(categoryId, categoryId);
  try {
    await deleteDoc(doc(db, 'categories', docId));
    await touchCloudMeta();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `categories/${docId}`);
  }
}

export async function syncGenreToCloud(genre: GenreItem): Promise<void> {
  if (!isCloudOwnerConnected()) return;
  await upsertCatalogDoc('genres', genre.id, 'genreId', {
    name: safeStr(genre.name || 'Genre', 80),
    slug: safeStr(genre.slug || '', 100),
    description: safeStr(genre.description || '', 240),
    isActive: Boolean(genre.isActive),
  });
  await touchCloudMeta();
}

export async function deleteGenreFromCloud(genreId: string): Promise<void> {
  if (!isCloudOwnerConnected()) return;
  const docId = safeCloudId(genreId, genreId);
  try {
    await deleteDoc(doc(db, 'genres', docId));
    await touchCloudMeta();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `genres/${docId}`);
  }
}

export async function syncSettingsToCloud(settings: SiteSettings): Promise<void> {
  if (!isCloudOwnerConnected()) return;
  const entries = Object.entries(settings).filter(([key]) => PUBLIC_SETTING_KEYS.has(key));
  for (const [key, val] of entries) {
    const settingValue =
      key === 'site_logo' || key === 'site_favicon' || key === 'seo_og_image'
        ? normalizeUrlForCloud(val)
        : safeStr(val, 1000);
    await upsertCatalogDoc('siteSettings', key, 'settingKey', {
      settingValue,
      isPublic: true,
    });
  }
  await touchCloudMeta();
}

async function touchCloudMeta(): Promise<void> {
  if (!isCloudOwnerConnected()) return;
  await upsertCatalogDoc('siteSettings', CLOUD_META_DOC_ID, 'settingKey', {
    settingValue: 'seeded',
    isPublic: true,
  });
}

export interface FullCatalogPushPayload {
  movies: AdminMovieItem[];
  sections: AdminHomepageSection[];
  actors: Actor[];
  categories: CategoryItem[];
  genres: GenreItem[];
  ads?: AdItem[];
  settings: SiteSettings;
}

async function batchUpsertCollection(
  collectionName: string,
  idField: string,
  items: Array<{ id: string; fields: Record<string, unknown> }>,
  uid: string
): Promise<number> {
  if (items.length === 0) return 0;
  const existingIds = new Set<string>();
  try {
    const snap = await getDocs(query(collection(db, collectionName), limit(1000)));
    snap.forEach((d) => existingIds.add(d.id));
  } catch {
    // Proceed with per-doc checks on fallback
  }

  let count = 0;
  const chunkSize = 200;
  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const item of chunk) {
      const docId = safeCloudId(item.id, `${collectionName}_${count}`);
      const ref = doc(db, collectionName, docId);
      if (existingIds.has(docId)) {
        batch.update(ref, {
          ...item.fields,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          [idField]: docId,
          ...item.fields,
          ownerUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      count += 1;
    }
    await batch.commit();
  }
  return count;
}

export async function pushFullCatalogToCloud(
  payload: FullCatalogPushPayload
): Promise<{
  movies: number;
  sections: number;
  actors: number;
  categories: number;
  genres: number;
}> {
  const uid = requireVerifiedOwnerUid();
  try {
    const movies = await batchUpsertCollection(
      'movies',
      'movieId',
      payload.movies.slice(0, 500).map((m) => ({
        id: m.id,
        fields: buildMovieCloudFields(m),
      })),
      uid
    );

    const sections = await batchUpsertCollection(
      'homepageSections',
      'sectionId',
      payload.sections.slice(0, 100).map((s) => ({
        id: s.id,
        fields: {
          title: safeStr(s.title || 'Section', 120),
          subtitle: safeStr(s.subtitle || '', 200),
          ruleType: normalizeRuleType(s.ruleType),
          ruleValue: safeStr(s.ruleValue || '', 120),
          movieIds: safeStringList(s.movieIds, 100, 128),
          sortOrder: Math.max(0, Math.min(10000, Math.round(Number(s.sortOrder) || 0))),
          isActive: Boolean(s.isActive),
        },
      })),
      uid
    );

    const actors = await batchUpsertCollection(
      'actors',
      'actorId',
      payload.actors.slice(0, 200).map((a) => ({
        id: a.id,
        fields: {
          name: safeStr(a.name || 'Actor', 120),
          industry: a.industry === 'south' ? 'south' : 'bollywood',
          avatarUrl: normalizeUrlForCloud(a.avatarUrl),
          accentColor: safeStr(a.accentColor || '#14b8a6', 40),
          bio: safeStr(a.bio || '', 1000),
          isActive: true,
        },
      })),
      uid
    );

    const categories = await batchUpsertCollection(
      'categories',
      'categoryId',
      payload.categories.slice(0, 100).map((c) => ({
        id: c.id,
        fields: {
          name: safeStr(c.name || 'Category', 80),
          slug: safeStr(c.slug || '', 100),
          description: safeStr(c.description || '', 240),
          sortOrder: Math.max(0, Math.min(10000, Math.round(Number(c.sortOrder) || 0))),
          isActive: Boolean(c.isActive),
        },
      })),
      uid
    );

    const genres = await batchUpsertCollection(
      'genres',
      'genreId',
      payload.genres.slice(0, 100).map((g) => ({
        id: g.id,
        fields: {
          name: safeStr(g.name || 'Genre', 80),
          slug: safeStr(g.slug || '', 100),
          description: safeStr(g.description || '', 240),
          isActive: Boolean(g.isActive),
        },
      })),
      uid
    );

    const settingItems = Object.entries(payload.settings)
      .filter(([key]) => PUBLIC_SETTING_KEYS.has(key))
      .map(([key, value]) => ({
        id: key,
        fields: {
          settingValue:
            key === 'site_logo' || key === 'site_favicon' || key === 'seo_og_image'
              ? normalizeUrlForCloud(value)
              : safeStr(value, 1000),
          isPublic: true,
        },
      }));

    settingItems.push({
      id: CLOUD_META_DOC_ID,
      fields: {
        settingValue: 'seeded',
        isPublic: true,
      },
    });

    if (Array.isArray(payload.ads) && payload.ads.length > 0) {
      await batchUpsertCollection(
        'ads',
        'adId',
        payload.ads.slice(0, 100).map((a) => ({
          id: a.id,
          fields: {
            title: safeStr(a.title || 'Ad', 120),
            adType: a.adType === 'image' || a.adType === 'embed' ? a.adType : 'link',
            targetUrl: normalizeUrlForCloud(a.targetUrl),
            imageUrl: normalizeUrlForCloud(a.imageUrl),
            htmlCode: String(a.htmlCode || '').slice(0, 10000),
            durationSeconds: Math.max(0, Math.min(120, Math.round(Number(a.durationSeconds ?? 5)))),
            sortOrder: Math.max(0, Math.min(10000, Math.round(Number(a.sortOrder ?? 0)))),
            isActive: Boolean(a.isActive),
            placements: safeStringList(a.placements, 15, 40),
          },
        })),
        uid
      );
    }

    await batchUpsertCollection('siteSettings', 'settingKey', settingItems, uid);
    return { movies, sections, actors, categories, genres };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'movies');
  }
}

export interface CloudCatalogCallbacks {
  onCloudActiveChange: (active: boolean) => void;
  onMovies: (movies: Movie[]) => void;
  onHomepageSections: (sections: HomepageSectionConfig[]) => void;
  onAds?: (ads: AdItem[]) => void;
  onActors: (actors: Actor[]) => void;
  onCategories: (categories: string[]) => void;
  onSettings: (settings: Partial<SiteSettings>) => void;
}

export function subscribeToCloudCatalog(callbacks: CloudCatalogCallbacks): Unsubscribe {
  let childUnsubs: Unsubscribe[] = [];
  let active = false;

  const stopChildren = () => {
    for (const unsub of childUnsubs) {
      unsub();
    }
    childUnsubs = [];
  };

  let latestCategories: Array<{ name: string; sortOrder: number }> = [];
  let latestGenres: string[] = [];

  const emitTaxonomy = () => {
    const sortedCats = [...latestCategories]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((c) => c.name);
    const merged = Array.from(new Set([...sortedCats, ...latestGenres]));
    callbacks.onCategories(merged);
  };

  const startChildren = () => {
    if (childUnsubs.length > 0) return;

    const moviesUnsub = onSnapshot(
      query(collection(db, 'movies'), where('publishStatus', '==', 'published'), limit(500)),
      (snap) => {
        const list = snap.docs
          .map((d) => mapCloudMovieDoc(d.id, d.data()))
          .filter((m) => !isLegacyDemoMovie(m.id, m.posterUrl));
        list.sort(compareMoviesByNewest);
        callbacks.onMovies(list);
      },
      (error) => {
        console.warn('Cloud movies listener unavailable:', error.message);
      }
    );

    const sectionsUnsub = onSnapshot(
      query(collection(db, 'homepageSections'), where('isActive', '==', true), limit(100)),
      (snap) => {
        const list: HomepageSectionConfig[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: safeStr(data.sectionId || d.id, 128),
              title: safeStr(data.title || 'Section', 120),
              subtitle: safeStr(data.subtitle || '', 200),
              ruleType: normalizeRuleType(data.ruleType),
              ruleValue: safeStr(data.ruleValue || '', 120),
              movieIds: Array.isArray(data.movieIds) ? data.movieIds.map(String) : [],
              sortOrder: Number(data.sortOrder || 0),
              isActive: Boolean(data.isActive),
            };
          })
          .filter((s) => !isRemovedLegacySection(s.id));
        list.sort((a, b) => a.sortOrder - b.sortOrder);
        callbacks.onHomepageSections(list);
      },
      (error) => {
        console.warn('Cloud homepageSections listener unavailable:', error.message);
      }
    );

    const actorsUnsub = onSnapshot(
      query(collection(db, 'actors'), where('isActive', '==', true), limit(200)),
      (snap) => {
        const list: Actor[] = snap.docs
          .map((d): Actor => {
            const data = d.data();
            return {
              id: safeStr(data.actorId || d.id, 128),
              name: safeStr(data.name || 'Actor', 120),
              industry: data.industry === 'south' ? 'south' : 'bollywood',
              avatarUrl: safeStr(data.avatarUrl || '', 1000),
              accentColor: safeStr(data.accentColor || '#14b8a6', 40),
              bio: safeStr(data.bio || '', 1000),
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name));
        callbacks.onActors(list);
      },
      (error) => {
        console.warn('Cloud actors listener unavailable:', error.message);
      }
    );

    const categoriesUnsub = onSnapshot(
      query(collection(db, 'categories'), where('isActive', '==', true), limit(100)),
      (snap) => {
        latestCategories = snap.docs.map((d) => {
          const data = d.data();
          return {
            name: safeStr(data.name || '', 80),
            sortOrder: Number(data.sortOrder || 0),
          };
        }).filter((c) => c.name.length > 0);
        emitTaxonomy();
      },
      (error) => {
        console.warn('Cloud categories listener unavailable:', error.message);
      }
    );

    const genresUnsub = onSnapshot(
      query(collection(db, 'genres'), where('isActive', '==', true), limit(100)),
      (snap) => {
        latestGenres = snap.docs
          .map((d) => safeStr(d.data().name || '', 80))
          .filter((name) => name.length > 0);
        emitTaxonomy();
      },
      (error) => {
        console.warn('Cloud genres listener unavailable:', error.message);
      }
    );

    const settingsUnsub = onSnapshot(
      query(collection(db, 'siteSettings'), where('isPublic', '==', true), limit(100)),
      (snap) => {
        const next: Record<string, string> = {};
        snap.docs.forEach((d) => {
          if (d.id === CLOUD_META_DOC_ID) return;
          const data = d.data();
          if (typeof data.settingValue === 'string') {
            next[d.id] = data.settingValue;
          }
        });
        if (Object.keys(next).length > 0) {
          callbacks.onSettings(next as Partial<SiteSettings>);
        }
      },
      (error) => {
        console.warn('Cloud settings listener unavailable:', error.message);
      }
    );

    const adsUnsub = onSnapshot(
      query(collection(db, 'ads'), where('isActive', '==', true), limit(100)),
      (snap) => {
        const list: AdItem[] = snap.docs
          .map((d): AdItem => {
            const data = d.data();
            const adType: AdType =
              data.adType === 'image' || data.adType === 'embed' ? data.adType : 'link';
            return {
              id: safeStr(data.adId || d.id, 128),
              title: safeStr(data.title || 'Ad', 120),
              adType,
              targetUrl: normalizeUrlForCloud(data.targetUrl),
              imageUrl: normalizeUrlForCloud(data.imageUrl),
              htmlCode: String(data.htmlCode || '').slice(0, 10000),
              durationSeconds: Math.max(0, Math.min(120, Math.round(Number(data.durationSeconds ?? 5)))),
              sortOrder: Math.max(0, Math.min(10000, Math.round(Number(data.sortOrder ?? 0)))),
              isActive: Boolean(data.isActive),
              placements: Array.isArray(data.placements)
                ? (data.placements.map(String) as AdPlacementKey[])
                : [],
            };
          })
          .sort((a, b) => a.sortOrder - b.sortOrder);
        callbacks.onAds?.(list);
      },
      (error) => {
        console.warn('Cloud ads listener unavailable:', error.message);
      }
    );

    childUnsubs = [
      moviesUnsub,
      sectionsUnsub,
      actorsUnsub,
      categoriesUnsub,
      genresUnsub,
      settingsUnsub,
      adsUnsub,
    ];
  };

  const metaUnsub = onSnapshot(
    doc(db, 'siteSettings', CLOUD_META_DOC_ID),
    (snap) => {
      const nextActive = snap.exists();
      if (nextActive !== active) {
        active = nextActive;
        callbacks.onCloudActiveChange(active);
      }
      if (nextActive) {
        startChildren();
      } else {
        stopChildren();
      }
    },
    (error) => {
      // Offline or unavailable: fall back smoothly to local SQLite catalog
      console.warn('Cloud catalog sentinel unavailable:', error.message);
      if (active) {
        active = false;
        callbacks.onCloudActiveChange(false);
      }
      stopChildren();
    }
  );

  return () => {
    metaUnsub();
    stopChildren();
  };
}
