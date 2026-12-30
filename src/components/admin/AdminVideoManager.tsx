import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Activity,
  CheckCircle2,
  Edit3,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Video,
  X,
  XCircle,
} from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import {
  isCloudOwnerConnected,
  syncMoviesBatchToCloud,
  syncMovieToCloud,
} from '../../lib/catalogSync';
import {
  clearPendingCloudMovieIds,
  markMoviesPendingCloudSync,
} from '../../utils/movieCloudPayload';
import { VideoProbeResponse, VideoSourceItem } from '../../types/admin';
import { resolvePlaybackSource } from '../../utils/adminLogic';
import { AdminConfirmDialog } from './AdminConfirmDialog';

interface AdminVideoManagerProps {
  canManageVideos: boolean;
  onCatalogMutated: () => void;
}

export const AdminVideoManager: React.FC<AdminVideoManagerProps> = ({
  canManageVideos,
  onCatalogMutated,
}) => {
  const [videos, setVideos] = useState<VideoSourceItem[]>([]);
  const [movieOptions, setMovieOptions] = useState<Array<{ id: string; title: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Quick Stream URL Tester
  const [probeUrl, setProbeUrl] = useState('');
  const [probeLoading, setProbeLoading] = useState(false);
  const [probeResult, setProbeResult] = useState<VideoProbeResponse | null>(null);
  const [scanSummary, setScanSummary] = useState<string | null>(null);
  const [scanningAll, setScanningAll] = useState(false);

  // Add / Replace Form
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formMovieId, setFormMovieId] = useState('');
  const [formSourceName, setFormSourceName] = useState('Server 1 - HD');
  const [formMp4Url, setFormMp4Url] = useState('');
  const [formHlsUrl, setFormHlsUrl] = useState('');
  const [formQuality, setFormQuality] = useState<'360p' | '480p' | '720p' | '1080p'>('1080p');
  const [formSubtitleUrl, setFormSubtitleUrl] = useState('');
  const [formDownloadUrl, setFormDownloadUrl] = useState('');
  const [formProvider, setFormProvider] = useState('Seniflex CDN');
  const [formStatus, setFormStatus] = useState<'active' | 'broken' | 'checking'>('active');
  const [formPrimary, setFormPrimary] = useState(true);
  const [formSaving, setFormSaving] = useState(false);

  // Video Preview Modal
  const [previewItem, setPreviewItem] = useState<VideoSourceItem | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const [deleteTarget, setDeleteTarget] = useState<VideoSourceItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const loadVideos = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getVideos({ search, status: statusFilter });
      setVideos(res.videos);
      setMovieOptions(res.movieOptions);
      if (!formMovieId && res.movieOptions.length > 0) {
        setFormMovieId(res.movieOptions[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load video sources.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadVideos();
  }, [search, statusFilter]);

  useEffect(() => {
    if (!previewItem) return;
    const videoEl = videoRef.current;
    const srcUrl = previewItem.hlsUrl || previewItem.mp4Url;
    const resolved = resolvePlaybackSource(srcUrl);
    if (!videoEl || !resolved.src || resolved.mode === 'iframe' || resolved.mode === 'invalid') return;

    setPreviewError(null);
    let hls: Hls | null = null;
    if (resolved.mode === 'hls') {
      if (Hls.isSupported()) {
        hls = new Hls({ enableWorker: true });
        hls.loadSource(resolved.src);
        hls.attachMedia(videoEl);
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          videoEl.play().catch(() => {});
        });
        hls.on(Hls.Events.ERROR, (_ev, data) => {
          if (data.fatal) {
            setPreviewError('Stream could not be loaded by HLS player.');
          }
        });
      } else {
        videoEl.src = resolved.src;
      }
    } else {
      videoEl.src = resolved.src;
      videoEl.load();
    }

    return () => {
      if (hls) hls.destroy();
    };
  }, [previewItem]);

  const handleTestStreamUrl = async (urlToTest: string, videoId?: string) => {
    setProbeLoading(true);
    setProbeResult(null);
    try {
      const res = await adminApi.probeVideo(urlToTest, videoId);
      setProbeResult(res);
      if (videoId) {
        await loadVideos();
      }
    } catch (err) {
      setProbeResult({
        ok: false,
        status: 'broken',
        kind: 'invalid',
        message: err instanceof Error ? err.message : 'Stream probe failed.',
      });
    } finally {
      setProbeLoading(false);
    }
  };

  const handleScanAllBroken = async () => {
    setScanningAll(true);
    setScanSummary(null);
    try {
      const res = await adminApi.scanVideos();
      setScanSummary(
        `Scan completed: ${res.checked} checked · ${res.active} active · ${res.broken} broken.`
      );
      await loadVideos();
      onCatalogMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Broken link scan failed.');
    } finally {
      setScanningAll(false);
    }
  };

  const openAddForm = () => {
    setEditingId(null);
    setFormSourceName('Server 1 - HD');
    setFormMp4Url('');
    setFormHlsUrl('');
    setFormQuality('1080p');
    setFormSubtitleUrl('');
    setFormDownloadUrl('');
    setFormProvider('Seniflex CDN');
    setFormStatus('active');
    setFormPrimary(false);
    setFormOpen(true);
  };

  const openEditForm = (item: VideoSourceItem) => {
    setEditingId(item.id);
    setFormMovieId(item.movieId || '');
    setFormSourceName(item.sourceName);
    setFormMp4Url(item.mp4Url);
    setFormHlsUrl(item.hlsUrl);
    setFormQuality(item.quality);
    setFormSubtitleUrl(item.subtitleUrl);
    setFormDownloadUrl(item.downloadUrl);
    setFormProvider(item.provider);
    setFormStatus(item.status);
    setFormPrimary(Boolean(item.isPrimary));
    setFormOpen(true);
  };

  const handleSaveSource = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const primaryUrl = formHlsUrl.trim() || formMp4Url.trim();
    const downloadUrlTrimmed = formDownloadUrl.trim();
    const hasValidDownload = /^(\/|https?:\/\/)/i.test(downloadUrlTrimmed);
    if (!primaryUrl && !hasValidDownload) {
      setError('Enter a valid streaming URL or a valid Download Link (https://... or /videos/...).');
      return;
    }
    if (primaryUrl && resolvePlaybackSource(primaryUrl).mode === 'invalid') {
      setError('Enter a valid https:// direct MP4/M3U8/Embed URL or local /videos/*.mp4 stream path.');
      return;
    }
    if (downloadUrlTrimmed && !hasValidDownload) {
      setError('Download Link must start with https://, http://, or /.');
      return;
    }

    setFormSaving(true);
    try {
      const affectedMovieId = formMovieId;
      let mutationRes: {
        syncedIds?: string[];
        syncedMovies?: import('../../types/admin').AdminMovieItem[];
      };
      if (editingId) {
        mutationRes = await adminApi.updateVideo(editingId, {
          sourceName: formSourceName.trim(),
          mp4Url: formMp4Url.trim(),
          hlsUrl: formHlsUrl.trim(),
          quality: formQuality,
          subtitleUrl: formSubtitleUrl.trim(),
          downloadUrl: formDownloadUrl.trim(),
          provider: formProvider.trim(),
          status: formStatus,
          isPrimary: formPrimary,
        });
      } else {
        mutationRes = await adminApi.createVideo({
          movieId: formMovieId,
          sourceName: formSourceName.trim(),
          mp4Url: formMp4Url.trim(),
          hlsUrl: formHlsUrl.trim(),
          quality: formQuality,
          subtitleUrl: formSubtitleUrl.trim(),
          downloadUrl: formDownloadUrl.trim(),
          provider: formProvider.trim(),
          status: formStatus,
          isPrimary: formPrimary,
        });
      }
      const syncedIds =
        mutationRes.syncedIds && mutationRes.syncedIds.length > 0
          ? mutationRes.syncedIds
          : affectedMovieId
          ? [affectedMovieId]
          : [];
      if (syncedIds.length > 0) {
        if (isCloudOwnerConnected()) {
          if (mutationRes.syncedMovies && mutationRes.syncedMovies.length > 1) {
            await syncMoviesBatchToCloud(mutationRes.syncedMovies);
            clearPendingCloudMovieIds(syncedIds);
          } else if (mutationRes.syncedMovies && mutationRes.syncedMovies.length === 1) {
            await syncMovieToCloud(mutationRes.syncedMovies[0]);
            clearPendingCloudMovieIds(syncedIds);
          } else if (affectedMovieId) {
            const movRes = await adminApi.getMovies({ pageSize: 500 });
            const matched = movRes.items.find((m) => m.id === affectedMovieId);
            if (matched) {
              await syncMovieToCloud(matched);
              clearPendingCloudMovieIds([affectedMovieId]);
            }
          }
        } else {
          markMoviesPendingCloudSync(syncedIds);
        }
      }
      setFormOpen(false);
      await loadVideos();
      onCatalogMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save video source.');
    } finally {
      setFormSaving(false);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setDialogError(null);
    setError(null);
    try {
      const affectedMovieId = deleteTarget.movieId || deleteTarget.movie_id || '';
      const mutationRes = await adminApi.deleteVideo(deleteTarget.id);
      const syncedIds =
        mutationRes.syncedIds && mutationRes.syncedIds.length > 0
          ? mutationRes.syncedIds
          : affectedMovieId
          ? [affectedMovieId]
          : [];
      if (syncedIds.length > 0) {
        if (isCloudOwnerConnected()) {
          if (mutationRes.syncedMovies && mutationRes.syncedMovies.length > 1) {
            await syncMoviesBatchToCloud(mutationRes.syncedMovies);
            clearPendingCloudMovieIds(syncedIds);
          } else if (mutationRes.syncedMovies && mutationRes.syncedMovies.length === 1) {
            await syncMovieToCloud(mutationRes.syncedMovies[0]);
            clearPendingCloudMovieIds(syncedIds);
          } else if (affectedMovieId) {
            const movRes = await adminApi.getMovies({ pageSize: 500 });
            const matched = movRes.items.find((m) => m.id === affectedMovieId);
            if (matched) {
              await syncMovieToCloud(matched);
              clearPendingCloudMovieIds([affectedMovieId]);
            }
          }
        } else {
          markMoviesPendingCloudSync(syncedIds);
        }
      }
      setDeleteTarget(null);
      await loadVideos();
      onCatalogMutated();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delete failed.';
      setDialogError(msg);
      setError(msg);
    } finally {
      setDeleteBusy(false);
    }
  };

  const brokenVideos = videos.filter((v) => v.status === 'broken');

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#f8fafc]">Video Management</h2>
          <p className="text-xs text-[#94a3b8]">
            Manage direct MP4 & HLS M3U8 streams, test playback reachability, and monitor broken sources.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={scanningAll}
            onClick={handleScanAllBroken}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#131a29] hover:bg-[#1b2436] border border-white/10 text-xs font-semibold text-[#cbd5e1] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#f5b915] ${scanningAll ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{scanningAll ? 'Scanning...' : 'Scan Broken Links'}</span>
          </button>

          {canManageVideos && (
            <button
              type="button"
              onClick={openAddForm}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#14b8a6] hover:brightness-110 text-xs font-bold text-[#0e131f] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Video Source</span>
            </button>
          )}
        </div>
      </div>

      {scanSummary && (
        <div className="rounded-lg bg-[#131a29] border border-[#14b8a6]/30 px-4 py-2.5 text-xs text-[#cbd5e1]">
          {scanSummary}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Test Video URL Utility */}
      <section className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-[#f8fafc]">
              Test Video URL & Direct Stream Validator
            </h3>
            <p className="text-[11px] text-[#94a3b8]">
              Accepts direct MP4/HLS (.m3u8) streams and /videos/*.mp4 files; rejects Google Drive, Dropbox, and HTML webpages.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={probeUrl}
            onChange={(e) => setProbeUrl(e.target.value)}
            aria-label="Video stream URL to test"
            placeholder="https://cdn.example.com/movie/master.m3u8 or /videos/server-hd.mp4"
            className="flex-1 rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3.5 py-2 text-xs text-[#f8fafc] focus:outline-none"
          />
          <button
            type="button"
            disabled={probeLoading}
            onClick={() => handleTestStreamUrl(probeUrl)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#14b8a6] hover:brightness-110 text-xs font-bold text-[#0e131f] cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Activity className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{probeLoading ? 'Testing...' : 'Test Video URL'}</span>
          </button>
        </div>

        {probeResult && (
          <div
            role="status"
            className={`rounded-lg border px-3.5 py-2.5 flex items-start gap-2.5 text-xs ${
              probeResult.ok
                ? 'bg-[#16a34a]/10 border-[#16a34a]/30 text-[#86efac]'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            {probeResult.ok ? (
              <CheckCircle2 className="w-4 h-4 text-[#16a34a] shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <div className="space-y-0.5">
              <p className="font-semibold">
                {probeResult.ok
                  ? probeResult.kind === 'embed'
                    ? 'Embeddable Watch Page Supported'
                    : 'Playable Direct Stream Verified'
                  : 'Stream Rejected / Broken'}
                {probeResult.httpStatus ? ` (HTTP ${probeResult.httpStatus})` : ''}
              </p>
              <p className="text-[11px] opacity-90">{probeResult.message}</p>
            </div>
          </div>
        )}
      </section>

      {/* Playback Error Monitoring Alert List */}
      {brokenVideos.length > 0 && (
        <section className="rounded-xl bg-[#131a29] border border-red-500/30 p-4 space-y-2">
          <p className="text-xs font-bold text-red-300 tabular-nums">
            Playback Error Monitoring: {brokenVideos.length} broken video source(s) flagged
          </p>
          <div className="divide-y divide-white/5">
            {brokenVideos.map((bv) => (
              <div key={bv.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#f8fafc]">
                  {bv.movieTitle} · {bv.sourceName} ({bv.quality})
                  {bv.lastError ? ` — ${bv.lastError}` : ''}
                </span>
                {canManageVideos && (
                  <button
                    type="button"
                    onClick={() => openEditForm(bv)}
                    className="text-xs font-semibold text-[#14b8a6] hover:underline cursor-pointer"
                  >
                    Replace URL
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#64748b] absolute left-3 top-2.5" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Filter video sources"
            placeholder="Search movie, provider, MP4 or HLS URL..."
            className="w-full rounded-lg bg-[#131a29] border border-white/10 focus:border-[#14b8a6] pl-9 pr-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
          />
        </div>
        <select
          aria-label="Filter by stream status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg bg-[#131a29] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
        >
          <option value="">All Stream Statuses</option>
          <option value="active">Active</option>
          <option value="broken">Broken</option>
          <option value="checking">Checking</option>
        </select>
      </div>

      {/* Sources Table */}
      <div className="rounded-xl bg-[#131a29] border border-white/10 overflow-hidden">
        {loading ? (
          <div className="p-5 space-y-2.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-11 rounded bg-[#1b2436] animate-pulse" />
            ))}
          </div>
        ) : videos.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Video className="w-8 h-8 text-[#64748b] mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-[#f8fafc]">No video sources found</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-[#94a3b8] bg-[#0e131f]/60">
                  <th className="py-3 px-4">Movie & Source</th>
                  <th className="py-3 px-4">Quality</th>
                  <th className="py-3 px-4">Provider</th>
                  <th className="py-3 px-4">Stream URL</th>
                  <th className="py-3 px-4">Download Link</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {videos.map((item) => {
                  const activeUrl = item.hlsUrl || item.mp4Url;
                  return (
                    <tr key={item.id} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 px-4">
                        <p className="font-semibold text-[#f8fafc]">{item.movieTitle}</p>
                        <p className="text-[11px] text-[#94a3b8]">
                          {item.sourceName} {item.isPrimary ? '· Primary' : ''}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 text-[#f5b915] font-semibold tabular-nums">
                        {item.quality}
                      </td>
                      <td className="py-2.5 px-4 text-[#cbd5e1]">{item.provider}</td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-[#94a3b8] max-w-[200px] truncate">
                        {activeUrl ? (
                          activeUrl
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#f5b915]/15 text-[#f5b915] border border-[#f5b915]/30 font-sans text-[10px] font-bold">
                            Download-Only
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] max-w-[180px] truncate">
                        {item.downloadUrl ? (
                          <span className="text-[#14b8a6]">{item.downloadUrl}</span>
                        ) : (
                          <span className="text-[#64748b] font-sans">Not set</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`font-semibold ${
                            item.status === 'active'
                              ? 'text-[#16a34a]'
                              : item.status === 'broken'
                              ? 'text-red-400'
                              : 'text-[#f5b915]'
                          }`}
                        >
                          {item.status === 'active'
                            ? 'Active'
                            : item.status === 'broken'
                            ? 'Broken'
                            : 'Checking'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!activeUrl}
                            onClick={() => handleTestStreamUrl(activeUrl, item.id)}
                            aria-label={`Test stream for ${item.movieTitle} ${item.sourceName}`}
                            className="px-2.5 py-1 rounded bg-[#1b2436] hover:bg-[#233048] text-[11px] font-semibold text-[#14b8a6] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Test
                          </button>
                          <button
                            type="button"
                            disabled={!activeUrl}
                            onClick={() => setPreviewItem(item)}
                            aria-label={`Preview video ${item.movieTitle} ${item.sourceName}`}
                            className="p-1.5 rounded bg-[#1b2436] hover:bg-[#233048] text-[#f8fafc] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Play className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          {canManageVideos && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditForm(item)}
                                aria-label={`Replace URL for ${item.movieTitle} ${item.sourceName}`}
                                className="p-1.5 rounded bg-[#1b2436] hover:bg-[#233048] text-[#cbd5e1] cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDialogError(null);
                                  setDeleteTarget(item);
                                }}
                                aria-label={`Delete source ${item.sourceName}`}
                                className="p-1.5 rounded bg-[#1b2436] hover:bg-red-600/20 text-[#94a3b8] hover:text-red-400 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Video Source Modal */}
      {formOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="video-form-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-lg rounded-xl bg-[#131a29] border border-white/10 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 id="video-form-title" className="font-display text-base font-bold text-[#f8fafc]">
                {editingId ? 'Replace / Update Video Source' : 'Add Video Source'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Close video source form"
                className="p-1.5 rounded-lg text-[#94a3b8] hover:text-[#f8fafc] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveSource} className="space-y-3.5">
              {!editingId && (
                <div className="space-y-1">
                  <label htmlFor="vid-movie" className="block text-xs font-semibold text-[#cbd5e1]">
                    Target Movie
                  </label>
                  <select
                    id="vid-movie"
                    value={formMovieId}
                    onChange={(e) => setFormMovieId(e.target.value)}
                    className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
                  >
                    {movieOptions.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="vid-source-name" className="block text-xs font-semibold text-[#cbd5e1]">
                    Source Label
                  </label>
                  <input
                    id="vid-source-name"
                    type="text"
                    required
                    value={formSourceName}
                    onChange={(e) => setFormSourceName(e.target.value)}
                    className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="vid-quality" className="block text-xs font-semibold text-[#cbd5e1]">
                    Video Quality
                  </label>
                  <select
                    id="vid-quality"
                    value={formQuality}
                    onChange={(e) =>
                      setFormQuality(e.target.value as '360p' | '480p' | '720p' | '1080p')
                    }
                    className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
                  >
                    <option value="1080p">1080p</option>
                    <option value="720p">720p</option>
                    <option value="480p">480p</option>
                    <option value="360p">360p</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="vid-mp4" className="block text-xs font-semibold text-[#cbd5e1]">
                  Direct MP4 / Embed URL (Optional for Download-Only)
                </label>
                <input
                  id="vid-mp4"
                  type="text"
                  value={formMp4Url}
                  onChange={(e) => setFormMp4Url(e.target.value)}
                  placeholder="Leave blank for Download-Only, or enter https://cdn.example.com/movie.mp4"
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="vid-hls" className="block text-xs font-semibold text-[#cbd5e1]">
                  HLS M3U8 URL (Optional)
                </label>
                <input
                  id="vid-hls"
                  type="text"
                  value={formHlsUrl}
                  onChange={(e) => setFormHlsUrl(e.target.value)}
                  placeholder="https://cdn.example.com/master.m3u8"
                  className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="vid-sub" className="block text-xs font-semibold text-[#cbd5e1]">
                    Subtitle URL (.vtt)
                  </label>
                  <input
                    id="vid-sub"
                    type="text"
                    value={formSubtitleUrl}
                    onChange={(e) => setFormSubtitleUrl(e.target.value)}
                    placeholder="Optional subtitle track URL"
                    className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="vid-dl" className="block text-xs font-semibold text-[#cbd5e1]">
                    Download Link (Downloading Only)
                  </label>
                  <input
                    id="vid-dl"
                    type="text"
                    value={formDownloadUrl}
                    onChange={(e) => setFormDownloadUrl(e.target.value)}
                    placeholder="https://download.example.com/movie.mp4"
                    className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="vid-provider" className="block text-xs font-semibold text-[#cbd5e1]">
                    Video Provider
                  </label>
                  <input
                    id="vid-provider"
                    type="text"
                    value={formProvider}
                    onChange={(e) => setFormProvider(e.target.value)}
                    className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="vid-status" className="block text-xs font-semibold text-[#cbd5e1]">
                    Video Status
                  </label>
                  <select
                    id="vid-status"
                    value={formStatus}
                    onChange={(e) =>
                      setFormStatus(e.target.value as 'active' | 'broken' | 'checking')
                    }
                    className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
                  >
                    <option value="active">Active</option>
                    <option value="checking">Checking</option>
                    <option value="broken">Broken</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={formPrimary}
                  onChange={(e) => setFormPrimary(e.target.checked)}
                  className="accent-[#14b8a6]"
                />
                <span>Set as primary playback server for this movie</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 rounded-lg bg-[#1b2436] text-xs font-semibold text-[#cbd5e1] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSaving}
                  className="px-4 py-2 rounded-lg bg-[#14b8a6] text-[#0e131f] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {formSaving ? 'Saving...' : editingId ? 'Save Source' : 'Add Source'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Preview Video Modal */}
      {previewItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="preview-video-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
        >
          <div className="w-full max-w-2xl rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 id="preview-video-title" className="font-display text-sm font-bold text-[#f8fafc]">
                Preview: {previewItem.movieTitle} — {previewItem.sourceName} ({previewItem.quality})
              </h3>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                aria-label="Close video preview"
                className="p-1.5 rounded-lg text-[#94a3b8] hover:text-[#f8fafc] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="aspect-video rounded-lg overflow-hidden bg-black border border-white/10">
              {(() => {
                const resolved = resolvePlaybackSource(previewItem.hlsUrl || previewItem.mp4Url);
                if (resolved.mode === 'iframe') {
                  return (
                    <iframe
                      src={resolved.src}
                      title={`Preview ${previewItem.movieTitle}`}
                      allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                      referrerPolicy="origin"
                      className="w-full h-full border-0"
                    />
                  );
                }
                return (
                  <video
                    ref={videoRef}
                    controls
                    playsInline
                    onError={() => setPreviewError('Video playback failed in browser preview.')}
                    className="w-full h-full object-contain"
                  />
                );
              })()}
            </div>
            {previewError && (
              <p className="text-xs text-red-400">{previewError}</p>
            )}
          </div>
        </div>
      )}

      <AdminConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Video Source"
        description={
          deleteTarget
            ? `Remove "${deleteTarget.sourceName}" (${deleteTarget.quality}) from ${deleteTarget.movieTitle}?`
            : ''
        }
        confirmLabel="Delete Source"
        busy={deleteBusy}
        error={dialogError}
        onConfirm={handleDeleteConfirmed}
        onCancel={() => {
          setDeleteTarget(null);
          setDialogError(null);
        }}
      />
    </div>
  );
};
