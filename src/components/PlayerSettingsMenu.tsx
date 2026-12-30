import React, { useEffect, useState } from 'react';
import {
  Captions,
  Check,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Moon,
  Quote,
  Server,
  SlidersHorizontal,
} from 'lucide-react';
import {
  buildQualitySummaryLabel,
  formatSleepCountdown,
  formatSpeedLabel,
  PLAYBACK_SPEED_OPTIONS,
  PlayerQualityOption,
  PlayerSubtitleOption,
  SettingsSubmenu,
  SLEEP_TIMER_PRESETS,
} from '../utils/playerSettingsLogic';
import type { ServerKey, ServerOption } from './CustomVideoPlayer';

interface PlayerSettingsMenuProps {
  open: boolean;
  onClose: () => void;
  annotationsEnabled: boolean;
  onToggleAnnotations: () => void;
  subtitles: PlayerSubtitleOption[];
  selectedSubtitleId: string;
  onSelectSubtitle: (id: string) => void;
  sleepPresetId: string;
  sleepRemainingSeconds: number | null;
  onSelectSleepPreset: (presetId: string) => void;
  playbackRate: number;
  onSelectPlaybackRate: (rate: number) => void;
  qualityOptions: PlayerQualityOption[];
  selectedQualityId: string;
  detectedAutoQualityLabel?: string;
  onSelectQuality: (qualityId: string) => void;
  availableServers: ServerOption[];
  activeServer: ServerKey;
  onSelectServer: (key: ServerKey) => void;
}

export const PlayerSettingsMenu: React.FC<PlayerSettingsMenuProps> = ({
  open,
  onClose,
  annotationsEnabled,
  onToggleAnnotations,
  subtitles,
  selectedSubtitleId,
  onSelectSubtitle,
  sleepPresetId,
  sleepRemainingSeconds,
  onSelectSleepPreset,
  playbackRate,
  onSelectPlaybackRate,
  qualityOptions,
  selectedQualityId,
  detectedAutoQualityLabel,
  onSelectQuality,
  availableServers,
  activeServer,
  onSelectServer,
}) => {
  const [submenu, setSubmenu] = useState<SettingsSubmenu>('main');

  useEffect(() => {
    if (!open) {
      setSubmenu('main');
    }
  }, [open]);

  if (!open) return null;

  const currentSubtitleLabel =
    selectedSubtitleId === 'off'
      ? 'Off'
      : subtitles.find((s) => s.id === selectedSubtitleId)?.label || 'On';

  const isEndTimer = sleepPresetId === 'end';
  const sleepSummaryLabel = formatSleepCountdown(sleepRemainingSeconds, isEndTimer);
  const speedSummaryLabel = formatSpeedLabel(playbackRate);
  const qualitySummaryLabel = buildQualitySummaryLabel(
    selectedQualityId,
    qualityOptions,
    detectedAutoQualityLabel
  );
  const activeServerLabel =
    availableServers.find((s) => s.key === activeServer)?.label || 'Server 1';

  const renderSubmenuHeader = (title: string) => (
    <button
      type="button"
      onClick={() => setSubmenu('main')}
      className="w-full flex items-center gap-2 px-3 py-2 border-b border-white/10 text-left text-[12.5px] font-medium text-white hover:bg-white/10 transition-colors cursor-pointer sticky top-0 bg-[#0b0b0b]/95 backdrop-blur-md z-10"
    >
      <ChevronLeft className="w-4 h-4 text-white/80 shrink-0" aria-hidden="true" />
      <span>{title}</span>
    </button>
  );

  return (
    <div
      role="menu"
      aria-label="Playback settings menu"
      onClick={(e) => e.stopPropagation()}
      className="absolute right-2.5 sm:right-3 bottom-[52px] sm:bottom-[58px] z-30 w-[248px] max-h-[calc(100%-68px)] overflow-y-auto rounded-xl bg-[#0b0b0b]/94 backdrop-blur-md border border-white/12 shadow-[0_14px_40px_rgba(0,0,0,0.75)] text-white"
    >
      {submenu === 'main' && (
        <div className="py-1.5">
          {/* Annotations Toggle */}
          <button
            type="button"
            role="switch"
            aria-checked={annotationsEnabled}
            onClick={onToggleAnnotations}
            className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <Quote className="w-[18px] h-[18px] text-white shrink-0" aria-hidden="true" />
              <span className="text-[13px] font-medium text-white truncate">Annotations</span>
            </span>
            <span
              className={`relative inline-flex h-[20px] w-[36px] shrink-0 items-center rounded-full transition-colors ${
                annotationsEnabled ? 'bg-[#e11d48]' : 'bg-white/30'
              }`}
            >
              <span
                className={`inline-block h-[16px] w-[16px] rounded-full bg-white shadow transition-transform ${
                  annotationsEnabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                }`}
              />
            </span>
          </button>

          {/* Subtitles/CC */}
          <button
            type="button"
            role="menuitem"
            onClick={() => setSubmenu('subtitles')}
            className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <Captions className="w-[18px] h-[18px] text-white shrink-0" aria-hidden="true" />
              <span className="text-[13px] font-medium text-white truncate">Subtitles/CC</span>
            </span>
            <span className="flex items-center gap-1 text-[12px] text-white/75 shrink-0">
              <span className="max-w-[82px] truncate">{currentSubtitleLabel}</span>
              <ChevronRight className="w-3.5 h-3.5 text-white/60" aria-hidden="true" />
            </span>
          </button>

          {/* Sleep timer */}
          <button
            type="button"
            role="menuitem"
            onClick={() => setSubmenu('sleep')}
            className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <Moon className="w-[18px] h-[18px] text-white shrink-0" aria-hidden="true" />
              <span className="text-[13px] font-medium text-white truncate">Sleep timer</span>
            </span>
            <span className="flex items-center gap-1 text-[12px] text-white/75 shrink-0 tabular-nums">
              <span>{sleepSummaryLabel}</span>
              <ChevronRight className="w-3.5 h-3.5 text-white/60" aria-hidden="true" />
            </span>
          </button>

          {/* Playback speed */}
          <button
            type="button"
            role="menuitem"
            onClick={() => setSubmenu('speed')}
            className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <Gauge className="w-[18px] h-[18px] text-white shrink-0" aria-hidden="true" />
              <span className="text-[13px] font-medium text-white truncate">Playback speed</span>
            </span>
            <span className="flex items-center gap-1 text-[12px] text-white/75 shrink-0">
              <span>{speedSummaryLabel}</span>
              <ChevronRight className="w-3.5 h-3.5 text-white/60" aria-hidden="true" />
            </span>
          </button>

          {/* Quality */}
          <button
            type="button"
            role="menuitem"
            onClick={() => setSubmenu('quality')}
            className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <SlidersHorizontal className="w-[18px] h-[18px] text-white shrink-0" aria-hidden="true" />
              <span className="text-[13px] font-medium text-white truncate">Quality</span>
            </span>
            <span className="flex items-center gap-1 text-[12px] text-white/75 shrink-0">
              <span className="max-w-[90px] truncate">{qualitySummaryLabel}</span>
              <ChevronRight className="w-3.5 h-3.5 text-white/60" aria-hidden="true" />
            </span>
          </button>

          {/* Server Switcher (only shown when multiple servers exist) */}
          {availableServers.length > 1 && (
            <button
              type="button"
              role="menuitem"
              onClick={() => setSubmenu('server')}
              className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 border-t border-white/10 mt-1 pt-2.5 hover:bg-white/10 transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-3 min-w-0">
                <Server className="w-[18px] h-[18px] text-white shrink-0" aria-hidden="true" />
                <span className="text-[13px] font-medium text-white truncate">Server</span>
              </span>
              <span className="flex items-center gap-1 text-[12px] text-white/75 shrink-0">
                <span className="max-w-[82px] truncate">{activeServerLabel}</span>
                <ChevronRight className="w-3.5 h-3.5 text-white/60" aria-hidden="true" />
              </span>
            </button>
          )}
        </div>
      )}

      {submenu === 'subtitles' && (
        <div>
          {renderSubmenuHeader('Subtitles/CC')}
          <div className="py-1">
            <button
              type="button"
              role="menuitemradio"
              aria-checked={selectedSubtitleId === 'off'}
              onClick={() => {
                onSelectSubtitle('off');
                onClose();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-1.5 text-[12.5px] hover:bg-white/10 transition-colors cursor-pointer"
            >
              <span className="w-4 flex items-center justify-center shrink-0">
                {selectedSubtitleId === 'off' && <Check className="w-3.5 h-3.5 text-white" aria-hidden="true" />}
              </span>
              <span>Off</span>
            </button>
            {subtitles.map((track) => {
              const active = selectedSubtitleId === track.id;
              return (
                <button
                  key={track.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    onSelectSubtitle(track.id);
                    onClose();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-1.5 text-[12.5px] hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <span className="w-4 flex items-center justify-center shrink-0">
                    {active && <Check className="w-3.5 h-3.5 text-white" aria-hidden="true" />}
                  </span>
                  <span className="truncate">{track.label}</span>
                </button>
              );
            })}
            {subtitles.length === 0 && (
              <p className="px-3 py-1.5 text-[11px] text-white/55">
                No subtitles available for this video.
              </p>
            )}
          </div>
        </div>
      )}

      {submenu === 'sleep' && (
        <div>
          {renderSubmenuHeader('Sleep timer')}
          <div className="py-1">
            {SLEEP_TIMER_PRESETS.map((preset) => {
              const active = sleepPresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    onSelectSleepPreset(preset.id);
                    onClose();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-1.5 text-[12.5px] hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <span className="w-4 flex items-center justify-center shrink-0">
                    {active && <Check className="w-3.5 h-3.5 text-white" aria-hidden="true" />}
                  </span>
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {submenu === 'speed' && (
        <div>
          {renderSubmenuHeader('Playback speed')}
          <div className="py-1">
            {PLAYBACK_SPEED_OPTIONS.map((rate) => {
              const active = Math.abs(playbackRate - rate) < 0.001;
              return (
                <button
                  key={rate}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    onSelectPlaybackRate(rate);
                    onClose();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-1.5 text-[12.5px] hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <span className="w-4 flex items-center justify-center shrink-0">
                    {active && <Check className="w-3.5 h-3.5 text-white" aria-hidden="true" />}
                  </span>
                  <span>{formatSpeedLabel(rate)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {submenu === 'quality' && (
        <div>
          {renderSubmenuHeader('Quality')}
          <div className="py-1">
            {qualityOptions.map((opt) => {
              const active = selectedQualityId === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    onSelectQuality(opt.id);
                    onClose();
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <span className="w-4 flex items-center justify-center shrink-0">
                    {active && <Check className="w-3.5 h-3.5 text-white" aria-hidden="true" />}
                  </span>
                  <span className="truncate">
                    {opt.id === 'auto' && detectedAutoQualityLabel
                      ? `Auto (${detectedAutoQualityLabel})`
                      : opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {submenu === 'server' && (
        <div>
          {renderSubmenuHeader('Server')}
          <div className="py-1">
            {availableServers.map((srv) => {
              const active = srv.key === activeServer;
              return (
                <button
                  key={srv.key}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    onSelectServer(srv.key);
                    onClose();
                  }}
                  className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13px] hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <span className="w-4 flex items-center justify-center shrink-0">
                    {active && <Check className="w-3.5 h-3.5 text-white" aria-hidden="true" />}
                  </span>
                  <span className="truncate">{srv.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
