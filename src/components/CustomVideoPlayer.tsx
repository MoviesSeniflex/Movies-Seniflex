import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import Hls from 'hls.js';
import {
  ExternalLink,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  Settings,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { resolvePlaybackSource } from '../utils/adminLogic';
import {
  formatHeightQualityLabel,
  PlayerQualityOption,
  PlayerSubtitleOption,
  SLEEP_TIMER_PRESETS,
} from '../utils/playerSettingsLogic';
import { PlayerSettingsMenu } from './PlayerSettingsMenu';
import { YouTubeCleanPlayer } from './YouTubeCleanPlayer';

export type ServerKey = 'server1' | 'server2' | 'server3';

export interface ServerOption {
  key: ServerKey;
  label: string;
  qualityLabel: string;
}

export interface CustomVideoPlayerHandle {
  captureFrame: () => { ok: boolean; reason?: string };
}

interface CustomVideoPlayerProps {
  title: string;
  posterUrl: string;
  currentUrl: string;
  activeServer: ServerKey;
  availableServers: ServerOption[];
  onSelectServer: (key: ServerKey) => void;
  onClose?: () => void;
  autoPlay?: boolean;
  subtitleUrl?: string;
}

const ANNOTATIONS_STORAGE_KEY = 'seniflex_player_annotations';

function readStoredAnnotations(): boolean {
  try {
    return window.localStorage.getItem(ANNOTATIONS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = s.toString().padStart(2, '0');
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${ss}`;
  }
  return `${m}:${ss}`;
}

export const CustomVideoPlayer = forwardRef<CustomVideoPlayerHandle, CustomVideoPlayerProps>(
  (
    {
      title,
      posterUrl,
      currentUrl,
      activeServer,
      availableServers,
      onSelectServer,
      onClose,
      autoPlay = true,
      subtitleUrl,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const hlsRef = useRef<Hls | null>(null);
    const progressRef = useRef<HTMLDivElement>(null);
    const hideTimerRef = useRef<number | null>(null);
    const toastTimerRef = useRef<number | null>(null);
    const sleepPresetRef = useRef<string>('off');

    const [forceEmbedFallback, setForceEmbedFallback] = useState(false);
    const [playerError, setPlayerError] = useState<string | null>(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isBuffering, setIsBuffering] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [bufferedEnd, setBufferedEnd] = useState(0);
    const [volume, setVolume] = useState(1);
    const [isMuted, setIsMuted] = useState(false);
    const [playbackRate, setPlaybackRate] = useState(1);
    const [annotationsEnabled, setAnnotationsEnabled] = useState<boolean>(readStoredAnnotations);
    const [subtitles, setSubtitles] = useState<PlayerSubtitleOption[]>([]);
    const [selectedSubtitleId, setSelectedSubtitleId] = useState<string>('off');
    const [sleepPresetId, setSleepPresetId] = useState<string>('off');
    const [sleepRemainingSeconds, setSleepRemainingSeconds] = useState<number | null>(null);
    const [qualityOptions, setQualityOptions] = useState<PlayerQualityOption[]>([
      { id: 'auto', label: 'Auto' },
    ]);
    const [selectedQualityId, setSelectedQualityId] = useState<string>('auto');
    const [detectedAutoQualityLabel, setDetectedAutoQualityLabel] = useState<string>('');
    const [statusToast, setStatusToast] = useState<string | null>(null);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [controlsVisible, setControlsVisible] = useState(true);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [isSeeking, setIsSeeking] = useState(false);
    const [hoverRatio, setHoverRatio] = useState<number | null>(null);

    useEffect(() => {
      sleepPresetRef.current = sleepPresetId;
    }, [sleepPresetId]);

    const showToast = useCallback((message: string) => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      setStatusToast(message);
      toastTimerRef.current = window.setTimeout(() => {
        setStatusToast(null);
      }, 2400);
    }, []);

    const syncTextTracksList = useCallback(() => {
      const video = videoRef.current;
      if (!video) return;
      const list: PlayerSubtitleOption[] = [];
      for (let i = 0; i < video.textTracks.length; i += 1) {
        const track = video.textTracks[i];
        if (!track) continue;
        list.push({
          id: `track-${i}`,
          label: track.label || track.language || `Track ${i + 1}`,
          lang: track.language || undefined,
        });
      }
      setSubtitles(list);
    }, []);

    const resolvedSource = resolvePlaybackSource(currentUrl);
    const activeMode =
      forceEmbedFallback && resolvedSource.externalUrl.startsWith('http')
        ? 'iframe'
        : resolvedSource.mode;

    const fallbackServer = availableServers.find((srv) => srv.key !== activeServer);

    useImperativeHandle(ref, () => ({
      captureFrame: () => {
        if (activeMode === 'iframe' || activeMode === 'invalid') {
          return {
            ok: false,
            reason: 'Frame capture works with direct MP4/HLS streams only.',
          };
        }
        const video = videoRef.current;
        if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
          return {
            ok: false,
            reason: 'Wait for a video frame to load before capturing.',
          };
        }
        try {
          const canvas = document.createElement('canvas');
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          if (!ctx) return { ok: false, reason: 'Could not initialize capture canvas.' };
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/png');
          const safeTitle = title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48) || 'movie';
          const stamp = formatTime(video.currentTime).replace(/:/g, '-');
          const a = document.createElement('a');
          a.href = dataUrl;
          a.download = `${safeTitle}_${stamp}.png`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          return { ok: true };
        } catch {
          return {
            ok: false,
            reason: 'Cannot capture frame from this external stream source.',
          };
        }
      },
    }));

    const scheduleHideControls = useCallback(() => {
      if (hideTimerRef.current) {
        window.clearTimeout(hideTimerRef.current);
      }
      setControlsVisible(true);
      if (isPlaying && !settingsOpen && !isSeeking) {
        hideTimerRef.current = window.setTimeout(() => {
          setControlsVisible(false);
        }, 2800);
      }
    }, [isPlaying, settingsOpen, isSeeking]);

    useEffect(() => {
      setForceEmbedFallback(false);
      setPlayerError(null);
      setCurrentTime(0);
      setDuration(0);
      setBufferedEnd(0);
      setSubtitles([]);
      setSelectedSubtitleId('off');
      setQualityOptions([{ id: 'auto', label: 'Auto' }]);
      setSelectedQualityId('auto');
      setDetectedAutoQualityLabel('');
    }, [currentUrl, activeServer]);

    useEffect(() => {
      if (activeMode === 'iframe' || activeMode === 'invalid') {
        setPlayerError(null);
        setIsBuffering(false);
        return;
      }

      const video = videoRef.current;
      if (!video || !resolvedSource.src) return;

      setPlayerError(null);
      setIsBuffering(true);
      let hls: Hls | null = null;

      if (activeMode === 'hls') {
        if (Hls.isSupported()) {
          hls = new Hls({ enableWorker: true });
          hlsRef.current = hls;
          hls.loadSource(resolvedSource.src);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
            const seen = new Set<number>();
            const opts: PlayerQualityOption[] = [];
            data.levels.forEach((lvl, idx) => {
              const label =
                formatHeightQualityLabel(lvl.height) ||
                (lvl.bitrate ? `${Math.round(lvl.bitrate / 1000)}k` : `Level ${idx + 1}`);
              const height = lvl.height || 0;
              if (height > 0 && seen.has(height)) return;
              if (height > 0) seen.add(height);
              opts.push({
                id: `hls-${idx}`,
                label,
                height,
              });
            });
            opts.sort((a, b) => (b.height || 0) - (a.height || 0));
            setQualityOptions([{ id: 'auto', label: 'Auto' }, ...opts]);
            if (autoPlay) {
              video.play().catch(() => {});
            }
          });
          hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
            const lvl = hls?.levels?.[data.level];
            const label = formatHeightQualityLabel(lvl?.height);
            if (label) setDetectedAutoQualityLabel(label);
          });
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal) {
              setIsBuffering(false);
              setPlayerError(
                'Stream unavailable on this server. Try switching servers in Settings.'
              );
            }
          });
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = resolvedSource.src;
          if (autoPlay) video.play().catch(() => {});
        } else {
          setIsBuffering(false);
          setPlayerError('HLS playback is not supported in this browser.');
        }
      } else {
        hlsRef.current = null;
        video.src = resolvedSource.src;
        video.load();
        if (autoPlay) {
          video.play().catch(() => {});
        }
      }

      return () => {
        if (hls) {
          hls.destroy();
          if (hlsRef.current === hls) hlsRef.current = null;
        }
      };
    }, [activeMode, resolvedSource.src, autoPlay]);

    useEffect(() => {
      const video = videoRef.current;
      if (!video) return;
      video.volume = isMuted ? 0 : volume;
      video.muted = isMuted;
    }, [volume, isMuted]);

    useEffect(() => {
      const video = videoRef.current;
      if (!video) return;
      video.playbackRate = playbackRate;
    }, [playbackRate]);

    useEffect(() => {
      const onFsChange = () => {
        setIsFullscreen(document.fullscreenElement === containerRef.current);
      };
      document.addEventListener('fullscreenchange', onFsChange);
      return () => document.removeEventListener('fullscreenchange', onFsChange);
    }, []);

    useEffect(() => {
      scheduleHideControls();
      return () => {
        if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      };
    }, [isPlaying, settingsOpen, isSeeking, scheduleHideControls]);

    useEffect(() => {
      return () => {
        if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      };
    }, []);

    useEffect(() => {
      if (sleepRemainingSeconds === null || sleepRemainingSeconds <= 0) return;
      const id = window.setInterval(() => {
        setSleepRemainingSeconds((prev) => {
          if (prev === null) return null;
          if (prev <= 1) {
            videoRef.current?.pause();
            setSleepPresetId('off');
            showToast('Sleep timer ended — playback paused');
            return null;
          }
          return prev - 1;
        });
      }, 1000);
      return () => window.clearInterval(id);
    }, [sleepRemainingSeconds !== null, showToast]);

    useEffect(() => {
      if (settingsOpen) syncTextTracksList();
    }, [settingsOpen, syncTextTracksList]);

    const handleToggleAnnotations = () => {
      setAnnotationsEnabled((prev) => {
        const next = !prev;
        try {
          window.localStorage.setItem(ANNOTATIONS_STORAGE_KEY, next ? '1' : '0');
        } catch {
          // ignore
        }
        showToast(next ? 'Annotations: On' : 'Annotations: Off');
        return next;
      });
    };

    const handleSelectSubtitle = (trackId: string) => {
      setSelectedSubtitleId(trackId);
      const video = videoRef.current;
      if (!video) return;
      for (let i = 0; i < video.textTracks.length; i += 1) {
        const track = video.textTracks[i];
        if (!track) continue;
        track.mode = trackId === `track-${i}` ? 'showing' : 'disabled';
      }
      if (trackId === 'off') {
        showToast('Subtitles/CC: Off');
      } else {
        const matched = subtitles.find((t) => t.id === trackId);
        showToast(`Subtitles/CC: ${matched?.label || 'On'}`);
      }
    };

    const handleSelectSleepPreset = (presetId: string) => {
      setSleepPresetId(presetId);
      const preset = SLEEP_TIMER_PRESETS.find((p) => p.id === presetId);
      if (!preset || preset.seconds === null) {
        setSleepRemainingSeconds(null);
        showToast('Sleep timer: Off');
      } else if (preset.seconds === -1) {
        setSleepRemainingSeconds(null);
        showToast('Sleep timer: End of video');
      } else {
        setSleepRemainingSeconds(preset.seconds);
        showToast(`Sleep timer set for ${preset.label}`);
      }
    };

    const handleSelectPlaybackRate = (rate: number) => {
      setPlaybackRate(rate);
      showToast(rate === 1 ? 'Playback speed: Normal' : `Playback speed: ${rate}x`);
    };

    const handleSelectQuality = (qualityId: string) => {
      setSelectedQualityId(qualityId);
      const hls = hlsRef.current;
      if (hls) {
        if (qualityId === 'auto') {
          hls.currentLevel = -1;
          showToast('Quality: Auto');
        } else if (qualityId.startsWith('hls-')) {
          const idx = Number(qualityId.slice(4));
          if (Number.isFinite(idx)) {
            hls.currentLevel = idx;
            const opt = qualityOptions.find((o) => o.id === qualityId);
            showToast(`Quality: ${opt?.label || 'Selected'}`);
          }
        }
      } else if (qualityId === 'auto') {
        showToast('Quality: Auto');
      }
    };

    const togglePlay = () => {
      const video = videoRef.current;
      if (!video) return;
      if (video.paused || video.ended) {
        video.play().catch(() => {});
      } else {
        video.pause();
      }
      scheduleHideControls();
    };

    const toggleMute = () => {
      if (isMuted || volume === 0) {
        setIsMuted(false);
        if (volume === 0) setVolume(0.7);
      } else {
        setIsMuted(true);
      }
      scheduleHideControls();
    };

    const toggleFullscreen = async () => {
      const el = containerRef.current;
      if (!el) return;
      try {
        if (document.fullscreenElement === el) {
          await document.exitFullscreen();
        } else {
          await el.requestFullscreen();
        }
      } catch {
        // Fullscreen may be restricted in iframe environments
      }
      scheduleHideControls();
    };

    const togglePiP = async () => {
      const video = videoRef.current;
      if (!video || !document.pictureInPictureEnabled) return;
      try {
        if (document.pictureInPictureElement === video) {
          await document.exitPictureInPicture();
        } else {
          await video.requestPictureInPicture();
        }
      } catch {
        // PiP may be unsupported/restricted
      }
    };

    const seekToClientX = useCallback(
      (clientX: number) => {
        const bar = progressRef.current;
        const video = videoRef.current;
        if (!bar || !video || !duration) return;
        const rect = bar.getBoundingClientRect();
        const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
        video.currentTime = ratio * duration;
        setCurrentTime(ratio * duration);
      },
      [duration]
    );

    useEffect(() => {
      if (!isSeeking) return;
      const handleMove = (e: MouseEvent) => seekToClientX(e.clientX);
      const handleUp = () => setIsSeeking(false);
      window.addEventListener('mousemove', handleMove);
      window.addEventListener('mouseup', handleUp);
      return () => {
        window.removeEventListener('mousemove', handleMove);
        window.removeEventListener('mouseup', handleUp);
      };
    }, [isSeeking, seekToClientX]);

    const handleProgressHover = (e: React.MouseEvent<HTMLDivElement>) => {
      const bar = progressRef.current;
      if (!bar || !duration) return;
      const rect = bar.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      setHoverRatio(ratio);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (activeMode !== 'mp4' && activeMode !== 'hls') return;
      const video = videoRef.current;
      if (!video) return;
      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        video.currentTime = Math.min(duration || 0, video.currentTime + 10);
        scheduleHideControls();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        video.currentTime = Math.max(0, video.currentTime - 10);
        scheduleHideControls();
      }
    };

    const playedPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
    const bufferedPercent = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
    const showOverlay = controlsVisible || !isPlaying || settingsOpen || isSeeking;

    return (
      <div className="w-full space-y-2">
        <div
          ref={containerRef}
          tabIndex={0}
          onKeyDown={handleKeyDown}
          onMouseMove={scheduleHideControls}
          onMouseLeave={() => {
            setHoverRatio(null);
            if (isPlaying && !settingsOpen && !isSeeking) {
              setControlsVisible(false);
            }
          }}
          className="group relative w-full aspect-video rounded-lg sm:rounded-xl overflow-hidden bg-black border-0 sm:border sm:border-white/10 shadow-lg sm:shadow-xl select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14b8a6]"
          data-testid="custom-video-player"
        >
          {/* Close Player button only for direct MP4/HLS mode so it never overlaps YouTube/embed controls */}
          {onClose && activeMode !== 'iframe' && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close player"
              title="Close player"
              className={`absolute top-2.5 right-2.5 z-30 w-7 h-7 rounded-full bg-black/65 hover:bg-black/90 text-white/90 hover:text-white border border-white/15 flex items-center justify-center transition-opacity duration-200 cursor-pointer ${
                showOverlay ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}

          {/* Embed / YouTube Clean Player / Iframe Playback Mode */}
          {activeMode === 'iframe' && resolvedSource.youtubeVideoId ? (
            <YouTubeCleanPlayer
              videoId={resolvedSource.youtubeVideoId}
              title={title}
              posterUrl={posterUrl}
              autoPlay={autoPlay}
              activeServer={activeServer}
              availableServers={availableServers}
              onSelectServer={onSelectServer}
              onClose={onClose}
            />
          ) : activeMode === 'iframe' && resolvedSource.src ? (
            <iframe
              src={resolvedSource.src}
              title={`Play ${title}`}
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              referrerPolicy="origin"
              className="block w-full h-full border-0 bg-black"
              data-testid="movie-embed-player"
            />
          ) : activeMode === 'invalid' ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#090d16] p-6 text-center gap-3">
            <p className="text-sm text-[#f8fafc] font-semibold">
              No valid playback URL is configured on this server.
            </p>
            {fallbackServer && (
              <button
                type="button"
                onClick={() => onSelectServer(fallbackServer.key)}
                className="px-4 py-2 rounded-full bg-[#4ade80] text-[#0e131f] text-xs font-bold cursor-pointer"
              >
                Try {fallbackServer.label}
              </button>
            )}
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              poster={posterUrl}
              crossOrigin="anonymous"
              onClick={() => {
                if (settingsOpen) {
                  setSettingsOpen(false);
                  return;
                }
                togglePlay();
              }}
              onDoubleClick={toggleFullscreen}
              onPlay={() => {
                setIsPlaying(true);
                setIsBuffering(false);
              }}
              onPause={() => setIsPlaying(false)}
              onEnded={() => {
                setIsPlaying(false);
                if (sleepPresetRef.current === 'end') {
                  setSleepPresetId('off');
                  setSleepRemainingSeconds(null);
                  showToast('Sleep timer ended');
                }
              }}
              onWaiting={() => setIsBuffering(true)}
              onCanPlay={() => setIsBuffering(false)}
              onPlaying={() => setIsBuffering(false)}
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                setDuration(v.duration || 0);
                const autoLabel = formatHeightQualityLabel(v.videoHeight);
                if (autoLabel) {
                  setDetectedAutoQualityLabel((prev) => prev || autoLabel);
                }
                syncTextTracksList();
              }}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                setCurrentTime(v.currentTime || 0);
                if (v.buffered.length > 0) {
                  setBufferedEnd(v.buffered.end(v.buffered.length - 1));
                }
              }}
              onError={() => {
                setIsBuffering(false);
                setPlayerError(
                  'Could not load stream on this server. Try switching servers below.'
                );
              }}
              className="w-full h-full object-contain bg-black cursor-pointer"
              data-testid="movie-video-player"
            >
              {subtitleUrl && (
                <track
                  kind="subtitles"
                  src={subtitleUrl}
                  label="Subtitles"
                  srcLang="en"
                />
              )}
            </video>

            {/* Center Loading Spinner (matches reference video) */}
            {isBuffering && !playerError && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <Loader2
                  className="w-10 h-10 text-white/90 animate-spin drop-shadow-lg"
                  aria-hidden="true"
                />
              </div>
            )}

            {/* Subtle Player Toast (settings feedback / sleep timer ended) */}
            {statusToast && (
              <div
                role="status"
                className="pointer-events-none absolute top-3 left-3 z-30 px-3 py-1 rounded-full bg-black/80 border border-white/15 text-[11px] font-medium text-white shadow-lg whitespace-nowrap max-w-[calc(100%-268px)] truncate"
              >
                {statusToast}
              </div>
            )}

            {/* Subtle Annotations Badge when toggled On */}
            {annotationsEnabled && isPlaying && !statusToast && (
              <div className="pointer-events-none absolute top-3 left-3 z-20 px-2.5 py-1 rounded-md bg-black/65 border border-white/15 text-[11px] font-medium text-white/90 max-w-[calc(100%-268px)] truncate">
                {title}
              </div>
            )}

            {/* Error Overlay */}
            {playerError && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#090d16]/92 p-6 text-center gap-3">
                <p className="text-sm text-[#f8fafc] font-semibold max-w-sm">
                  {playerError}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {resolvedSource.externalUrl.startsWith('http') && (
                    <button
                      type="button"
                      onClick={() => {
                        setPlayerError(null);
                        setForceEmbedFallback(true);
                      }}
                      className="px-4 py-1.5 rounded-full bg-[#f5b915] text-[#0e131f] text-xs font-bold cursor-pointer"
                    >
                      Load Embedded Player
                    </button>
                  )}
                  {fallbackServer && (
                    <button
                      type="button"
                      onClick={() => onSelectServer(fallbackServer.key)}
                      className="px-4 py-1.5 rounded-full bg-[#4ade80] text-[#0e131f] text-xs font-bold cursor-pointer"
                    >
                      Try {fallbackServer.label}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Settings Popover */}
            <PlayerSettingsMenu
              open={settingsOpen}
              onClose={() => setSettingsOpen(false)}
              annotationsEnabled={annotationsEnabled}
              onToggleAnnotations={handleToggleAnnotations}
              subtitles={subtitles}
              selectedSubtitleId={selectedSubtitleId}
              onSelectSubtitle={handleSelectSubtitle}
              sleepPresetId={sleepPresetId}
              sleepRemainingSeconds={sleepRemainingSeconds}
              onSelectSleepPreset={handleSelectSleepPreset}
              playbackRate={playbackRate}
              onSelectPlaybackRate={handleSelectPlaybackRate}
              qualityOptions={qualityOptions}
              selectedQualityId={selectedQualityId}
              detectedAutoQualityLabel={detectedAutoQualityLabel}
              onSelectQuality={handleSelectQuality}
              availableServers={availableServers}
              activeServer={activeServer}
              onSelectServer={onSelectServer}
            />

            {/* Sleek Custom Bottom Control Bar (matches reference video) */}
            <div
              className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/90 via-black/55 to-transparent pt-8 pb-2.5 px-3 transition-opacity duration-200 ${
                showOverlay ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Progress Seek Bar with Hover Timestamp Tooltip */}
              <div
                ref={progressRef}
                role="slider"
                aria-label="Seek video"
                aria-valuemin={0}
                aria-valuemax={Math.floor(duration)}
                aria-valuenow={Math.floor(currentTime)}
                onMouseDown={(e) => {
                  setIsSeeking(true);
                  seekToClientX(e.clientX);
                }}
                onMouseMove={handleProgressHover}
                onMouseLeave={() => setHoverRatio(null)}
                className="relative h-5 flex items-center cursor-pointer group/seek"
              >
                {/* Hover Time Preview Tooltip */}
                {hoverRatio !== null && duration > 0 && (
                  <div
                    style={{ left: `${hoverRatio * 100}%` }}
                    className="pointer-events-none absolute -top-6 -translate-x-1/2 px-1.5 py-0.5 rounded bg-white text-[#0e131f] text-[10px] font-bold tabular-nums shadow-md"
                  >
                    {formatTime(hoverRatio * duration)}
                  </div>
                )}

                <div className="relative w-full h-1 group-hover/seek:h-1.5 rounded-full bg-white/30 transition-all overflow-hidden">
                  {/* Buffered Bar */}
                  <div
                    style={{ width: `${bufferedPercent}%` }}
                    className="absolute inset-y-0 left-0 bg-white/35 rounded-full"
                  />
                  {/* Played Bar (mint/emerald accent matching reference video) */}
                  <div
                    style={{ width: `${playedPercent}%` }}
                    className="absolute inset-y-0 left-0 bg-[#4ade80] rounded-full"
                  />
                </div>

                {/* Scrubber Thumb */}
                <span
                  style={{ left: `${playedPercent}%` }}
                  className="pointer-events-none absolute w-3.5 h-3.5 -translate-x-1/2 rounded-full bg-white shadow-md scale-90 group-hover/seek:scale-110 transition-transform"
                />
              </div>

              {/* Control Buttons Row */}
              <div className="flex items-center justify-between gap-2 pt-1">
                {/* Left Controls: Play/Pause, Timestamp, Volume, PiP */}
                <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="p-1.5 rounded-md text-white hover:bg-white/15 transition-colors cursor-pointer"
                  >
                    {isPlaying ? (
                      <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                    )}
                  </button>

                  <span className="text-[11px] sm:text-xs font-medium text-white/95 tabular-nums whitespace-nowrap">
                    {formatTime(currentTime)} / {formatTime(duration)}
                  </span>

                  {/* Volume Control with Hover Slider */}
                  <div className="group/vol flex items-center gap-1">
                    <button
                      type="button"
                      onClick={toggleMute}
                      aria-label={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
                      className="p-1.5 rounded-md text-white hover:bg-white/15 transition-colors cursor-pointer"
                    >
                      {isMuted || volume === 0 ? (
                        <VolumeX className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={isMuted ? 0 : volume}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setVolume(val);
                        setIsMuted(val === 0);
                      }}
                      aria-label="Volume"
                      className="w-0 opacity-0 group-hover/vol:w-14 group-hover/vol:opacity-100 focus:w-14 focus:opacity-100 transition-all duration-150 accent-[#4ade80] h-1 cursor-pointer"
                    />
                  </div>

                  {/* Picture in Picture */}
                  <button
                    type="button"
                    onClick={togglePiP}
                    aria-label="Picture in Picture"
                    title="Picture in Picture"
                    className="hidden sm:inline-flex p-1.5 rounded-md text-white hover:bg-white/15 transition-colors cursor-pointer"
                  >
                    <PictureInPicture2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                {/* Right Controls: Settings Gear & Fullscreen */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen((prev) => !prev)}
                    aria-label="Playback settings"
                    title="Server & speed settings"
                    aria-expanded={settingsOpen}
                    className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                      settingsOpen
                        ? 'bg-white/20 text-[#4ade80]'
                        : 'text-white hover:bg-white/15'
                    }`}
                  >
                    <Settings className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                    title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                    className="p-1.5 rounded-md text-white hover:bg-[#4ade80] hover:text-[#0e131f] transition-colors cursor-pointer"
                  >
                    {isFullscreen ? (
                      <Minimize className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Maximize className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
        </div>

        {/* Non-overlapping server switcher strip below iframe embeds when multiple servers exist */}
        {activeMode === 'iframe' && resolvedSource.src && availableServers.length > 1 && (
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {availableServers.map((srv) => (
                <button
                  key={srv.key}
                  type="button"
                  onClick={() => onSelectServer(srv.key)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    srv.key === activeServer
                      ? 'bg-[#4ade80] text-[#0e131f]'
                      : 'bg-[#1f293d] text-[#cbd5e1] hover:bg-[#28354f] hover:text-white'
                  }`}
                >
                  {srv.label}
                </button>
              ))}
            </div>
            {resolvedSource.externalUrl.startsWith('http') && !resolvedSource.youtubeVideoId && (
              <a
                href={resolvedSource.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-[#4ade80] hover:underline font-semibold shrink-0"
              >
                <span>Source</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            )}
          </div>
        )}
      </div>
    );
  }
);

CustomVideoPlayer.displayName = 'CustomVideoPlayer';
