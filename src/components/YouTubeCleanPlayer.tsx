import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  Settings,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { ServerKey, ServerOption } from './CustomVideoPlayer';

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getVideoLoadedFraction: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTGlobal {
  Player: new (
    element: HTMLElement | string,
    options: {
      host?: string;
      videoId: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: () => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState?: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
  };
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTGlobal> | null = null;

function loadYouTubeIframeApi(): Promise<YTGlobal> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTGlobal>((resolve, reject) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    const timeoutId = window.setTimeout(() => {
      ytApiPromise = null;
      reject(new Error('YouTube API timed out'));
    }, 8000);

    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeoutId);
      prevCallback?.();
      if (window.YT && typeof window.YT.Player === 'function') {
        resolve(window.YT);
      } else {
        ytApiPromise = null;
        reject(new Error('YouTube API missing Player constructor'));
      }
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeoutId);
        ytApiPromise = null;
        reject(new Error('Failed to load YouTube IFrame API'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];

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

interface YouTubeCleanPlayerProps {
  videoId: string;
  title: string;
  posterUrl: string;
  autoPlay?: boolean;
  activeServer: ServerKey;
  availableServers: ServerOption[];
  onSelectServer: (key: ServerKey) => void;
  onClose?: () => void;
}

export const YouTubeCleanPlayer: React.FC<YouTubeCleanPlayerProps> = ({
  videoId,
  title,
  posterUrl,
  autoPlay = true,
  activeServer,
  availableServers,
  onSelectServer,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | null>(null);

  const [apiFailed, setApiFailed] = useState(false);
  const [playerReady, setPlayerReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasStartedOnce, setHasStartedOnce] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [isEnded, setIsEnded] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedRatio, setBufferedRatio] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isSeeking, setIsSeeking] = useState(false);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);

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
    let cancelled = false;
    setApiFailed(false);
    setPlayerReady(false);
    setIsPlaying(false);
    setHasStartedOnce(false);
    setIsBuffering(true);
    setIsEnded(false);
    setCurrentTime(0);
    setDuration(0);
    setBufferedRatio(0);

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !mountRef.current) return;
        // Fresh inner node so YT.Player can safely replace it with an iframe
        const hostNode = document.createElement('div');
        hostNode.className = 'w-full h-full';
        mountRef.current.innerHTML = '';
        mountRef.current.appendChild(hostNode);

        const instance = new YT.Player(hostNode, {
          host: 'https://www.youtube-nocookie.com',
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: autoPlay ? 1 : 0,
            controls: 0,
            rel: 0,
            iv_load_policy: 3,
            cc_load_policy: 0,
            disablekb: 1,
            fs: 0,
            playsinline: 1,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (event) => {
              if (cancelled) return;
              playerRef.current = event.target;
              setPlayerReady(true);
              const d = event.target.getDuration?.() || 0;
              if (d > 0) setDuration(d);
              if (autoPlay) {
                try {
                  event.target.playVideo();
                } catch {
                  // Autoplay may be blocked by browser policy
                }
              } else {
                setIsBuffering(false);
              }
            },
            onStateChange: (event) => {
              if (cancelled) return;
              const state = event.data;
              if (state === 1) {
                // PLAYING
                setIsPlaying(true);
                setHasStartedOnce(true);
                setIsBuffering(false);
                setIsEnded(false);
                const d = event.target.getDuration?.() || 0;
                if (d > 0) setDuration(d);
              } else if (state === 2) {
                // PAUSED
                setIsPlaying(false);
                setIsBuffering(false);
              } else if (state === 3) {
                // BUFFERING
                setIsBuffering(true);
              } else if (state === 0) {
                // ENDED
                setIsPlaying(false);
                setIsBuffering(false);
                setIsEnded(true);
              } else if (state === -1 || state === 5) {
                // UNSTARTED / CUED
                setIsBuffering(false);
              }
            },
            onError: () => {
              if (cancelled) return;
              setIsBuffering(false);
              setApiFailed(true);
            },
          },
        });
        playerRef.current = instance;
      })
      .catch(() => {
        if (!cancelled) {
          setIsBuffering(false);
          setApiFailed(true);
        }
      });

    return () => {
      cancelled = true;
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore destroy errors
        }
        playerRef.current = null;
      }
      if (mountRef.current) {
        mountRef.current.innerHTML = '';
      }
    };
  }, [videoId, autoPlay]);

  // Smooth progress polling while playing
  useEffect(() => {
    if (!isPlaying || !playerReady) return;
    const timer = window.setInterval(() => {
      const p = playerRef.current;
      if (!p) return;
      try {
        const ct = p.getCurrentTime?.() || 0;
        const dur = p.getDuration?.() || 0;
        const frac = p.getVideoLoadedFraction?.() || 0;
        if (!isSeeking) setCurrentTime(ct);
        if (dur > 0) setDuration(dur);
        setBufferedRatio(Math.min(1, Math.max(0, frac)));
      } catch {
        // ignore transient errors
      }
    }, 350);
    return () => window.clearInterval(timer);
  }, [isPlaying, playerReady, isSeeking]);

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

  const togglePlay = () => {
    const p = playerRef.current;
    if (!p) return;
    try {
      if (isPlaying) {
        p.pauseVideo();
      } else {
        if (isEnded) {
          p.seekTo(0, true);
          setIsEnded(false);
        }
        p.playVideo();
      }
    } catch {
      // ignore
    }
    scheduleHideControls();
  };

  const toggleMute = () => {
    const p = playerRef.current;
    if (!p) return;
    try {
      if (isMuted || volume === 0) {
        p.unMute();
        const nextVol = volume === 0 ? 0.7 : volume;
        p.setVolume(Math.round(nextVol * 100));
        setVolume(nextVol);
        setIsMuted(false);
      } else {
        p.mute();
        setIsMuted(true);
      }
    } catch {
      // ignore
    }
    scheduleHideControls();
  };

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    const p = playerRef.current;
    if (!p) return;
    try {
      if (val === 0) {
        p.mute();
        setIsMuted(true);
      } else {
        p.unMute();
        p.setVolume(Math.round(val * 100));
        setIsMuted(false);
      }
    } catch {
      // ignore
    }
  };

  const handleSpeedChange = (rate: number) => {
    setPlaybackRate(rate);
    setSettingsOpen(false);
    const p = playerRef.current;
    if (!p) return;
    try {
      p.setPlaybackRate(rate);
    } catch {
      // ignore
    }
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

  const seekToClientX = useCallback(
    (clientX: number) => {
      const bar = progressRef.current;
      const p = playerRef.current;
      if (!bar || !p || !duration) return;
      const rect = bar.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const targetSec = ratio * duration;
      setCurrentTime(targetSec);
      try {
        p.seekTo(targetSec, true);
      } catch {
        // ignore
      }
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
    const p = playerRef.current;
    if (!p) return;
    if (e.key === ' ' || e.key.toLowerCase() === 'k') {
      e.preventDefault();
      togglePlay();
    } else if (e.key.toLowerCase() === 'm') {
      e.preventDefault();
      toggleMute();
    } else if (e.key.toLowerCase() === 'f') {
      e.preventDefault();
      void toggleFullscreen();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = Math.min(duration || 0, currentTime + 10);
      setCurrentTime(next);
      p.seekTo(next, true);
      scheduleHideControls();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = Math.max(0, currentTime - 10);
      setCurrentTime(next);
      p.seekTo(next, true);
      scheduleHideControls();
    }
  };

  if (apiFailed) {
    return (
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?autoplay=${autoPlay ? 1 : 0}&rel=0&iv_load_policy=3&cc_load_policy=0&playsinline=1`}
        title={`Play ${title}`}
        allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
        referrerPolicy="origin"
        className="block w-full h-full border-0 bg-black"
        data-testid="movie-embed-player"
      />
    );
  }

  const playedPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPercent = bufferedRatio * 100;
  const showOverlay = controlsVisible || !isPlaying || settingsOpen || isSeeking;
  // Cover YouTube's paused "More videos / YouTube logo" card cleanly when paused or ended
  const showCleanPausedBackdrop = !isPlaying && !isBuffering;

  return (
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
      className="group relative w-full h-full bg-black overflow-hidden select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#14b8a6]"
      data-testid="youtube-clean-player"
    >
      {/* YouTube iframe mounted cleanly with controls=0 and clipped edges so top/bottom YouTube chrome stays hidden */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden bg-black">
        <div
          ref={mountRef}
          className="absolute inset-x-0 -top-[14%] -bottom-[14%] w-full h-[128%]"
        />
      </div>

      {/* Interaction shield: single click toggles Play/Pause, double click toggles Fullscreen */}
      <button
        type="button"
        onClick={togglePlay}
        onDoubleClick={() => void toggleFullscreen()}
        aria-label={isPlaying ? `Pause ${title}` : `Play ${title}`}
        className="absolute inset-0 z-10 w-full h-full cursor-pointer bg-transparent focus:outline-none"
      />

      {/* Clean Pause / Ended / Initial Cover Overlay (blocks YouTube's "More videos" & logo bar) */}
      {showCleanPausedBackdrop && (
        <div
          onClick={togglePlay}
          className="absolute inset-0 z-[15] flex flex-col items-center justify-center bg-[#090d16]/75 backdrop-blur-[4px] cursor-pointer transition-opacity duration-200"
        >
          {posterUrl && !hasStartedOnce && (
            <img
              src={posterUrl}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 w-full h-full object-cover opacity-35 blur-[2px]"
            />
          )}
          <div className="relative z-10 flex flex-col items-center gap-3">
            <span className="w-16 h-16 rounded-full bg-[#4ade80] hover:brightness-110 text-[#0e131f] flex items-center justify-center shadow-2xl transition-transform hover:scale-105">
              <Play className="w-7 h-7 fill-current ml-1" aria-hidden="true" />
            </span>
            <p className="text-xs sm:text-sm font-semibold text-white/90 drop-shadow px-4 text-center line-clamp-1">
              {isEnded ? `Replay ${title}` : title}
            </p>
          </div>
        </div>
      )}

      {/* Center Buffering Spinner */}
      {isBuffering && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/25">
          <Loader2
            className="w-10 h-10 text-white/90 animate-spin drop-shadow-lg"
            aria-hidden="true"
          />
        </div>
      )}

      {/* Optional Close Player button */}
      {onClose && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          aria-label="Close player"
          title="Close player"
          className={`absolute top-2.5 right-2.5 z-30 w-7 h-7 rounded-full bg-black/65 hover:bg-black/90 text-white/90 hover:text-white border border-white/15 flex items-center justify-center transition-opacity duration-200 cursor-pointer ${
            showOverlay ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}

      {/* Settings Popover (Server & Speed) */}
      {settingsOpen && (
        <div
          className="absolute right-3 bottom-[68px] z-30 w-52 rounded-xl bg-[#0d1320]/95 backdrop-blur-md border border-white/15 shadow-2xl p-2 text-xs text-[#f8fafc] space-y-2"
          onClick={(e) => e.stopPropagation()}
        >
          {availableServers.length > 0 && (
            <div className="space-y-1">
              <p className="px-2 pt-0.5 text-[10px] font-bold uppercase tracking-wider text-[#94a3b8]">
                Playback Server
              </p>
              {availableServers.map((srv) => {
                const active = srv.key === activeServer;
                return (
                  <button
                    key={srv.key}
                    type="button"
                    onClick={() => {
                      onSelectServer(srv.key);
                      setSettingsOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#4ade80]/15 text-[#4ade80] font-semibold'
                        : 'hover:bg-white/10 text-[#cbd5e1]'
                    }`}
                  >
                    <span className="truncate">{srv.label}</span>
                    {active && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}

          <div className="border-t border-white/10 pt-2 space-y-1">
            <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-[#94a3b8]">
              Speed
            </p>
            <div className="grid grid-cols-3 gap-1 px-1 pb-1">
              {SPEED_OPTIONS.map((rate) => {
                const active = playbackRate === rate;
                return (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => handleSpeedChange(rate)}
                    className={`py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#4ade80] text-[#0e131f]'
                        : 'bg-white/5 hover:bg-white/15 text-[#cbd5e1]'
                    }`}
                  >
                    {rate}x
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Sleek Custom Bottom Control Bar (matches direct MP4/HLS player) */}
      <div
        className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/60 to-transparent pt-8 pb-2.5 px-3 transition-opacity duration-200 ${
          showOverlay ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Seek Bar */}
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
          {hoverRatio !== null && duration > 0 && (
            <div
              style={{ left: `${hoverRatio * 100}%` }}
              className="pointer-events-none absolute -top-6 -translate-x-1/2 px-1.5 py-0.5 rounded bg-white text-[#0e131f] text-[10px] font-bold tabular-nums shadow-md"
            >
              {formatTime(hoverRatio * duration)}
            </div>
          )}

          <div className="relative w-full h-1 group-hover/seek:h-1.5 rounded-full bg-white/30 transition-all overflow-hidden">
            <div
              style={{ width: `${bufferedPercent}%` }}
              className="absolute inset-y-0 left-0 bg-white/35 rounded-full"
            />
            <div
              style={{ width: `${playedPercent}%` }}
              className="absolute inset-y-0 left-0 bg-[#4ade80] rounded-full"
            />
          </div>

          <span
            style={{ left: `${playedPercent}%` }}
            className="pointer-events-none absolute w-3.5 h-3.5 -translate-x-1/2 rounded-full bg-white shadow-md scale-90 group-hover/seek:scale-110 transition-transform"
          />
        </div>

        {/* Control Buttons */}
        <div className="flex items-center justify-between gap-2 pt-1">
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
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                aria-label="Volume"
                className="w-0 opacity-0 group-hover/vol:w-14 group-hover/vol:opacity-100 focus:w-14 focus:opacity-100 transition-all duration-150 accent-[#4ade80] h-1 cursor-pointer"
              />
            </div>
          </div>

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
              onClick={() => void toggleFullscreen()}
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
    </div>
  );
};
