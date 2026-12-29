import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronRight,
  Download,
  Flag,
  Forward,
  Home,
  ListPlus,
  Play,
  Search,
  Star,
} from 'lucide-react';
import { publicApi } from '../services/adminApi';
import { Movie } from '../types/movie';
import {
  REPORT_ISSUE_OPTIONS,
  validateUserReportInput,
} from '../utils/adminLogic';
import {
  getCleanMovieTitle,
  getMovieBreadcrumbRegion,
  getMovieRating,
  getMovieReleaseDate,
  getRecommendedMovies,
  resolveDownloadTargetUrl,
} from '../utils/catalogLogic';
import {
  buildVerifiedDownloadUrl,
  createTrackedShareLink,
  reportCaptureEvent,
  trackExternalDownloadClick,
  trackWatchEvent,
} from '../utils/visitorTracker';
import {
  CustomVideoPlayer,
  CustomVideoPlayerHandle,
  ServerKey,
  ServerOption,
} from './CustomVideoPlayer';
import { MovieSectionRow } from './MovieSectionRow';

interface WatchPageProps {
  movie: Movie;
  allMovies: Movie[];
  watchLaterIds: string[];
  onBack: () => void;
  onGoHome: () => void;
  onOpenSearch: () => void;
  onSelectCategory: (category: string) => void;
  onSelectMovie: (movie: Movie) => void;
  onToggleWatchLater: (movieId: string) => void;
  onSelectActorName: (actorName: string) => void;
  bannerSlot?: React.ReactNode;
}

const SERVER_OPTIONS: ServerOption[] = [
  { key: 'server1', label: 'Server 1 - HD', qualityLabel: '1080p HD (MP4)' },
  { key: 'server2', label: 'Server 2 - Fast', qualityLabel: '720p Fast Mirror' },
  { key: 'server3', label: 'Server 3 - Multi Audio', qualityLabel: '480p Multi Audio' },
];

const SAVED_REPORT_EMAIL_KEY = 'seniflex_saved_report_email';

function loadSavedReportEmail(): string {
  try {
    return localStorage.getItem(SAVED_REPORT_EMAIL_KEY) || '';
  } catch {
    return '';
  }
}

export const WatchPage: React.FC<WatchPageProps> = ({
  movie,
  allMovies,
  watchLaterIds,
  onBack,
  onGoHome,
  onOpenSearch,
  onSelectCategory,
  onSelectMovie,
  onToggleWatchLater,
  onSelectActorName,
  bannerSlot,
}) => {
  const [isPlayerOpen, setIsPlayerOpen] = useState(false);
  const [activeServer, setActiveServer] = useState<ServerKey>('server1');
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [audioHelpOpen, setAudioHelpOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [selectedIssues, setSelectedIssues] = useState<string[]>([]);
  const [reportNotes, setReportNotes] = useState('');
  const [reportEmail, setReportEmail] = useState<string>(() => loadSavedReportEmail());
  const [saveReportEmail, setSaveReportEmail] = useState<boolean>(() => Boolean(loadSavedReportEmail()));
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportSubmitted, setReportSubmitted] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [captureFeedback, setCaptureFeedback] = useState<string | null>(null);

  const playerRef = useRef<CustomVideoPlayerHandle>(null);

  const isSaved = watchLaterIds.includes(movie.id);
  const availableServers = SERVER_OPTIONS.filter((srv) =>
    Boolean((movie.servers[srv.key] || '').trim())
  );
  const hasPlayableStream = availableServers.length > 0;
  const activeServerHasUrl = Boolean((movie.servers[activeServer] || '').trim());
  const currentUrl = activeServerHasUrl
    ? (movie.servers[activeServer] || '').trim()
    : availableServers[0]
    ? (movie.servers[availableServers[0].key] || '').trim()
    : '';
  const recommended = getRecommendedMovies(allMovies, movie, 10);

  const cleanTitle = getCleanMovieTitle(movie.title);
  const releaseDate = getMovieReleaseDate(movie);
  const rating = getMovieRating(movie);
  const region = getMovieBreadcrumbRegion(movie);

  useEffect(() => {
    setIsPlayerOpen(false);
    setActiveServer(availableServers[0]?.key || 'server1');
    setDownloadOpen(false);
    setAudioHelpOpen(false);
    setReportOpen(false);
    setReportSubmitted(false);
    setSelectedIssues([]);
    setReportNotes('');
    setReportError(null);
    const saved = loadSavedReportEmail();
    setReportEmail(saved);
    setSaveReportEmail(Boolean(saved));
    setShareCopied(false);
    setCaptureFeedback(null);
  }, [movie.id]);

  useEffect(() => {
    if (!activeServerHasUrl && availableServers.length > 0) {
      setActiveServer(availableServers[0].key);
    }
  }, [activeServerHasUrl, availableServers]);

  useEffect(() => {
    if (!downloadOpen && !reportOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDownloadOpen(false);
        setReportOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [downloadOpen, reportOpen]);

  const handleStartPlayback = () => {
    if (!hasPlayableStream) {
      setDownloadOpen(true);
      return;
    }
    setIsPlayerOpen(true);
    const width = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const deviceType = width < 640 ? 'Mobile' : width < 1024 ? 'Tablet' : 'Desktop';
    trackWatchEvent(movie.id, cleanTitle);
    publicApi
      .recordWatchEvent({
        movieId: movie.id,
        durationMinutes: 8,
        progressPercent: 18,
        deviceType,
      })
      .catch(() => {});
  };

  const handleCapture = () => {
    reportCaptureEvent('capture_button', `/watch/${movie.id}`, `Frame capture on ${cleanTitle}`);
    const res = playerRef.current?.captureFrame();
    if (!res) return;
    setCaptureFeedback(res.ok ? 'Captured!' : res.reason || 'Capture unavailable');
    setTimeout(() => setCaptureFeedback(null), 2400);
  };

  const handleShare = async () => {
    const shareText = `${cleanTitle} (${movie.year}) — Movies Seniflex`;
    const trackedUrl = await createTrackedShareLink(
      movie.id,
      'copy_link',
      `/?movie=${encodeURIComponent(movie.id)}`
    );
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(`${shareText} · ${trackedUrl}`);
      }
    } catch {
      // Clipboard may be restricted; still confirm copy feedback cleanly
    }
    setShareCopied(true);
    setTimeout(() => setShareCopied(false), 2400);
  };

  const toggleReportIssue = (issue: string) => {
    setReportError(null);
    setSelectedIssues((prev) =>
      prev.includes(issue) ? prev.filter((item) => item !== issue) : [...prev, issue]
    );
  };

  const openReportModal = () => {
    const saved = loadSavedReportEmail();
    setSelectedIssues([]);
    setReportNotes('');
    setReportError(null);
    setReportSubmitted(false);
    setReportEmail(saved);
    setSaveReportEmail(Boolean(saved));
    setReportOpen(true);
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErr = validateUserReportInput({
      issues: selectedIssues,
      details: reportNotes,
      email: reportEmail,
    });
    if (validationErr) {
      setReportError(validationErr);
      return;
    }

    setReportError(null);
    setReportSubmitting(true);
    const trimmedEmail = reportEmail.trim();

    try {
      await publicApi.submitReport({
        movieId: movie.id,
        movieTitle: cleanTitle,
        issues: selectedIssues,
        reason:
          selectedIssues.length > 0 ? selectedIssues.join(', ') : 'Other problem',
        details: reportNotes.trim(),
        email: trimmedEmail,
      });

      try {
        if (saveReportEmail && trimmedEmail) {
          localStorage.setItem(SAVED_REPORT_EMAIL_KEY, trimmedEmail);
        } else if (!saveReportEmail) {
          localStorage.removeItem(SAVED_REPORT_EMAIL_KEY);
        }
      } catch {
        // Ignore storage quota issues
      }

      setReportSubmitted(true);
      setTimeout(() => {
        setReportOpen(false);
      }, 1600);
    } catch (err) {
      setReportError(
        err instanceof Error ? err.message : 'Could not send report. Please try again.'
      );
    } finally {
      setReportSubmitting(false);
    }
  };

  const renderMetadataRows = (compact = false) => (
    <div className={compact ? 'space-y-2.5 text-[13.5px] sm:text-[14.5px]' : 'space-y-3 sm:space-y-3.5 text-sm sm:text-[15px]'}>
      <div>
        <span className="font-bold text-[#f8fafc]">Title: </span>
        <span className="text-[#cbd5e1]">{cleanTitle}</span>
      </div>

      <div>
        <span className="font-bold text-[#f8fafc]">Year: </span>
        <span className="text-[#cbd5e1] tabular-nums">{movie.year}</span>
      </div>

      <div>
        <span className="font-bold text-[#f8fafc]">Released: </span>
        <span className="text-[#cbd5e1]">{releaseDate}</span>
      </div>

      <div>
        <span className="font-bold text-[#f8fafc]">Language: </span>
        <span className="text-[#cbd5e1]">{movie.languageLabel}</span>
      </div>

      <div>
        <span className="font-bold text-[#f8fafc]">Star cast: </span>
        <span className="text-[#cbd5e1]">
          {movie.cast.map((actorName, idx) => (
            <React.Fragment key={actorName}>
              <button
                type="button"
                onClick={() => onSelectActorName(actorName)}
                className="text-[#cbd5e1] hover:text-[#f5b915] hover:underline transition-colors cursor-pointer"
              >
                {actorName}
              </button>
              {idx < movie.cast.length - 1 && ', '}
            </React.Fragment>
          ))}
        </span>
      </div>

      <div>
        <span className="font-bold text-[#f8fafc]">Genre: </span>
        <span className="text-[#cbd5e1]">{movie.genres.join(' • ')}</span>
      </div>
    </div>
  );

  const renderActionButtons = (showCapture: boolean) => (
    <div
      className={`flex items-center pt-1 ${
        showCapture
          ? 'flex-nowrap overflow-x-auto no-scrollbar gap-2 pb-0.5'
          : 'flex-nowrap overflow-x-auto no-scrollbar gap-2 pb-0.5 md:flex-wrap md:gap-3'
      }`}
    >
      <button
        type="button"
        onClick={() => onToggleWatchLater(movie.id)}
        aria-pressed={isSaved}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1f293d] hover:bg-[#28354f] border border-white/10 font-medium text-[#f8fafc] transition-colors cursor-pointer whitespace-nowrap ${
          showCapture
            ? 'px-3 sm:px-3.5 py-2 text-xs sm:text-[13px]'
            : 'px-4 sm:px-5 py-2.5 text-xs sm:text-sm gap-2'
        }`}
      >
        {isSaved ? (
          <>
            <span className="inline-flex items-center justify-center w-4 h-4 rounded-[4px] bg-[#f5b915] text-[#0e131f] shrink-0">
              <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />
            </span>
            <span>Saved</span>
          </>
        ) : (
          <>
            <ListPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Save</span>
          </>
        )}
      </button>

      <button
        type="button"
        onClick={() => setDownloadOpen(true)}
        title="Clicking here will not play any video directly — this link is for downloading only."
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1f293d] hover:bg-[#28354f] border border-white/10 font-medium text-[#f8fafc] transition-colors cursor-pointer whitespace-nowrap ${
          showCapture
            ? 'px-3 sm:px-3.5 py-2 text-xs sm:text-[13px]'
            : 'px-4 sm:px-5 py-2.5 text-xs sm:text-sm gap-2'
        }`}
      >
        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Download</span>
      </button>

      <button
        type="button"
        onClick={handleShare}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border font-medium transition-colors cursor-pointer whitespace-nowrap ${
          showCapture
            ? 'px-3 sm:px-3.5 py-2 text-xs sm:text-[13px]'
            : 'px-4 sm:px-5 py-2.5 text-xs sm:text-sm gap-2'
        } ${
          shareCopied
            ? 'bg-[#14b8a6] text-[#0e131f] border-[#14b8a6] font-semibold'
            : 'bg-[#1f293d] hover:bg-[#28354f] text-[#f8fafc] border-white/10'
        }`}
      >
        {shareCopied ? (
          <>
            <Check className="w-4 h-4 stroke-[2.5] shrink-0" aria-hidden="true" />
            <span>Copied!</span>
          </>
        ) : (
          <>
            <Forward className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Share</span>
          </>
        )}
      </button>

      <button
        type="button"
        onClick={openReportModal}
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1f293d] hover:bg-[#28354f] border border-white/10 font-medium text-[#f8fafc] transition-colors cursor-pointer whitespace-nowrap ${
          showCapture
            ? 'px-3 sm:px-3.5 py-2 text-xs sm:text-[13px]'
            : 'px-4 sm:px-5 py-2.5 text-xs sm:text-sm gap-2'
        }`}
      >
        <Flag className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>Report</span>
      </button>

      {showCapture && (
        <button
          type="button"
          onClick={handleCapture}
          title="Capture current video frame as PNG"
          className={`inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-lg border text-xs sm:text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
            captureFeedback === 'Captured!'
              ? 'bg-[#4ade80] text-[#0e131f] border-[#4ade80] font-semibold'
              : 'bg-[#1f293d] hover:bg-[#28354f] text-[#f8fafc] border-white/10'
          }`}
        >
          {captureFeedback === 'Captured!' ? (
            <>
              <Check className="w-4 h-4 stroke-[2.5] shrink-0" aria-hidden="true" />
              <span>Captured!</span>
            </>
          ) : (
            <>
              <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Capture</span>
            </>
          )}
        </button>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0e131f]">
      {/* Watch Page Top Bar */}
      <div className="sticky top-0 z-40 bg-[#0d1320]/95 backdrop-blur-md border-b border-white/10">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full text-[#f8fafc] hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#f5b915]"
            >
              <ArrowLeft className="w-5 h-5" aria-hidden="true" />
            </button>
            <h1 className="font-display text-base sm:text-lg font-medium text-[#f8fafc]">
              {hasPlayableStream ? 'Watch movie' : 'Download movie'}
            </h1>
          </div>

          <button
            type="button"
            onClick={onOpenSearch}
            aria-label="Search movies"
            className="inline-flex items-center justify-center w-9 h-9 rounded-full text-[#f8fafc] hover:bg-white/10 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#14b8a6]"
          >
            <Search className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 sm:py-5 space-y-6 sm:space-y-8">
        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="flex items-center flex-wrap gap-2 text-xs sm:text-sm text-[#94a3b8]"
        >
          <button
            type="button"
            onClick={onGoHome}
            aria-label="Home"
            className="inline-flex items-center text-[#94a3b8] hover:text-[#f5b915] transition-colors cursor-pointer"
          >
            <Home className="w-4 h-4" aria-hidden="true" />
          </button>
          <ChevronRight className="w-3.5 h-3.5 opacity-60" aria-hidden="true" />
          <button
            type="button"
            onClick={() => onSelectCategory('Movies')}
            className="hover:text-[#f8fafc] transition-colors cursor-pointer"
          >
            movies
          </button>
          <ChevronRight className="w-3.5 h-3.5 opacity-60" aria-hidden="true" />
          <button
            type="button"
            onClick={() => onSelectCategory(region.categoryFilter)}
            className="hover:text-[#f8fafc] transition-colors cursor-pointer lowercase"
          >
            {region.label}
          </button>
        </nav>

        {/* Main Single Movie Card — Transforms In-Place from Poster State to Side-by-Side Player State */}
        <section
          aria-label={isPlayerOpen ? 'Movie video player and details' : 'Movie details and actions'}
          className="w-full mx-auto transition-all bg-transparent border-0 rounded-none shadow-none p-0"
        >
          {isPlayerOpen && hasPlayableStream ? (
            /* ACTIVE PLAYING STATE — Mobile stacks full-width player -> actions -> note -> metadata; desktop side-by-side */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-7 items-center">
              {/* Left Half: Custom Video Player */}
              <div className="lg:col-span-6 w-full">
                <CustomVideoPlayer
                  ref={playerRef}
                  title={cleanTitle}
                  posterUrl={movie.posterUrl}
                  currentUrl={currentUrl}
                  activeServer={activeServer}
                  availableServers={availableServers}
                  onSelectServer={setActiveServer}
                  onClose={() => setIsPlayerOpen(false)}
                  autoPlay
                />
                {captureFeedback && captureFeedback !== 'Captured!' && (
                  <p className="mt-2 text-xs text-[#f5b915]" role="status">
                    {captureFeedback}
                  </p>
                )}
              </div>

              {/* Right Half: On mobile Action Buttons -> Note -> Metadata; on desktop Metadata + Thumbnail -> Note -> Action Buttons */}
              <div className="lg:col-span-6 flex flex-col justify-between gap-3.5 lg:gap-4">
                <div className="order-3 lg:order-1 flex items-start justify-between gap-4 pt-1 lg:pt-0">
                  <div className="flex-1 min-w-0">
                    {renderMetadataRows(true)}
                  </div>

                  {/* Far-right compact poster thumbnail on desktop */}
                  <div className="hidden lg:block w-[108px] rounded-lg overflow-hidden bg-[#0e131f] border border-white/10 shadow-lg shrink-0 self-center">
                    <img
                      src={movie.posterUrl}
                      alt={movie.title}
                      referrerPolicy="no-referrer"
                      className="block w-full h-auto max-h-[162px] object-contain"
                    />
                  </div>
                </div>

                {/* Yellow Playback Note */}
                <p className="order-2 text-xs sm:text-[13.5px] leading-relaxed">
                  <span className="font-bold text-[#f8fafc]">Note: </span>
                  <span className="text-[#f5b915] font-medium">
                    If this movie isn&apos;t playing correctly, try all available
                    playback option or click the &quot;Report&quot; button. We
                    appreciate your feedback and support!
                  </span>
                </p>

                {/* 5 Action Buttons: Save/Saved, Download, Share, Report, Capture */}
                <div className="order-1 lg:order-3">
                  {renderActionButtons(true)}
                </div>
              </div>
            </div>
          ) : (
            /* BEFORE PLAY STATE — Mobile matches reference (full-width poster -> action buttons -> note -> metadata); desktop side-by-side */
            <div className="flex flex-col md:flex-row gap-4 md:gap-10 items-stretch md:items-start">
              {/* Left Column: Compact centered poster on mobile matching reference, fixed card on desktop */}
              <div className="w-[84%] max-w-[320px] mx-auto md:mx-0 md:w-full md:max-w-[265px] shrink-0">
                {hasPlayableStream ? (
                  <button
                    type="button"
                    onClick={handleStartPlayback}
                    aria-label={`Play ${cleanTitle}`}
                    className="relative block w-full rounded-xl overflow-hidden bg-[#0e131f] border border-white/10 shadow-xl group cursor-pointer focus-visible:outline-2 focus-visible:outline-[#f5b915]"
                  >
                    <img
                      src={movie.posterUrl}
                      alt={movie.title}
                      referrerPolicy="no-referrer"
                      className="block w-full aspect-[4/5] max-h-[400px] md:max-h-[390px] object-cover object-center transition-transform duration-200 group-hover:scale-[1.02]"
                    />

                    {/* Top-right Rating Badge */}
                    <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#0b101b]/85 backdrop-blur-xs text-xs font-bold text-[#f8fafc] shadow">
                      <Star
                        className="w-3.5 h-3.5 text-[#f5b915] fill-[#f5b915]"
                        aria-hidden="true"
                      />
                      <span className="tabular-nums">{rating}</span>
                    </span>

                    {/* Center Circular Outline Play Button */}
                    <span className="absolute inset-0 flex items-center justify-center bg-black/10 group-hover:bg-black/25 transition-colors">
                      <span className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[#0b101b]/65 border-2 border-white/95 flex items-center justify-center text-white shadow-lg transition-transform duration-150 group-hover:scale-110">
                        <Play
                          className="w-5 h-5 sm:w-6 sm:h-6 ml-0.5"
                          aria-hidden="true"
                        />
                      </span>
                    </span>
                  </button>
                ) : (
                  <div className="relative w-full rounded-xl overflow-hidden bg-[#0e131f] border border-white/10 shadow-xl">
                    <img
                      src={movie.posterUrl}
                      alt={movie.title}
                      referrerPolicy="no-referrer"
                      className="block w-full aspect-[4/5] max-h-[400px] md:max-h-[390px] object-cover object-center"
                    />
                    <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#0b101b]/85 backdrop-blur-xs text-xs font-bold text-[#f8fafc] shadow">
                      <Star
                        className="w-3.5 h-3.5 text-[#f5b915] fill-[#f5b915]"
                        aria-hidden="true"
                      />
                      <span className="tabular-nums">{rating}</span>
                    </span>
                    <span className="absolute inset-x-0 bottom-3 flex justify-center pointer-events-none">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#0b101b]/90 border border-[#f5b915]/50 text-[#f5b915] text-[11px] font-bold tracking-wide uppercase shadow-lg">
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Download Only</span>
                      </span>
                    </span>
                  </div>
                )}
              </div>

              {/* Right Column: Mobile orders Action Buttons -> Note -> Metadata; desktop orders Metadata -> Note -> Action Buttons */}
              <div className="flex-1 w-full flex flex-col gap-3.5 md:gap-4">
                <div className="order-3 md:order-1 pt-1 md:pt-0">
                  {renderMetadataRows(false)}
                </div>

                {/* Playback / Download-Only Note */}
                <p className="order-2 md:pt-2 text-sm leading-relaxed">
                  <span className="font-bold text-[#f8fafc]">Note: </span>
                  <span className="text-[#f5b915] font-medium">
                    {hasPlayableStream
                      ? 'If this movie isn\'t playing correctly, try all available playback option or click the "Report" button. We appreciate your feedback and support!'
                      : 'This title is available for Download Only. Use the "Download" button below to choose your preferred quality.'}
                  </span>
                </p>

                {/* Action Buttons: Save, Download, Share, Report */}
                <div className="order-1 md:order-3 md:pt-3">{renderActionButtons(false)}</div>
              </div>
            </div>
          )}
        </section>

        {bannerSlot}

        {/* Recommended Movies Slider */}
        <div className="pt-2 pb-6">
          <MovieSectionRow
            title="Recommended Movies"
            movies={recommended}
            watchLaterIds={watchLaterIds}
            onSelectMovie={onSelectMovie}
            onToggleWatchLater={onToggleWatchLater}
          />
        </div>
      </div>

      {/* Download Options Modal */}
      {downloadOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="download-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setDownloadOpen(false);
              setAudioHelpOpen(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-3 sm:p-4 overflow-y-auto"
        >
          <div className="w-full max-w-[440px] max-h-[calc(100dvh-24px)] overflow-y-auto bg-white text-[#111827] [color-scheme:light] rounded-2xl px-5 sm:px-6 py-5 shadow-2xl space-y-4">
            {/* Header Row: Left Download Options title + Right Report link */}
            <div className="flex items-center justify-between px-1">
              <h2
                id="download-modal-title"
                className="inline-flex items-center gap-2 text-[19px] sm:text-[21px] font-bold text-[#0f172a] tracking-tight"
              >
                <Download className="w-5 h-5 text-[#0f172a] stroke-[2] shrink-0" aria-hidden="true" />
                <span>Download Options</span>
              </h2>
              <button
                type="button"
                onClick={() => {
                  setDownloadOpen(false);
                  setAudioHelpOpen(false);
                  openReportModal();
                }}
                className="text-[14px] font-medium text-[#111827] hover:text-[#2563eb] transition-colors cursor-pointer px-1 py-0.5 shrink-0"
              >
                Report
              </button>
            </div>

            {/* Language + Quality Heading */}
            <p className="text-center text-[16px] sm:text-[17px] font-semibold text-[#111827] pt-0.5">
              {(() => {
                const rawLang = (movie.languageLabel || 'Hindi')
                  .split(/[+/•,]/)[0]
                  .replace(/\b(dubbed|audio|multi)\b/gi, '')
                  .trim();
                const displayLang = rawLang || movie.languageLabel || 'Movie';
                return `${displayLang} (${movie.quality})`;
              })()}
            </p>

            {/* Light Blue-Gray VLC Note Box */}
            <div className="rounded-md bg-[#f4f7fb] px-3.5 py-2.5 text-[12.5px] sm:text-[13px] leading-[1.45] text-[#334155]">
              <span className="font-bold text-[#0f172a]">Note: </span>
              If the downloaded file is not playing properly on your device, install the{' '}
              <span className="font-bold text-[#d97706]">VLC Player</span> from the official website.{' '}
              <a
                href="https://www.videolan.org/vlc/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#2563eb] hover:underline"
              >
                Click here to download VLC Player
              </a>
              .
            </div>

            {/* Expandable Multi-Audio Help Link */}
            <div>
              <button
                type="button"
                onClick={() => setAudioHelpOpen((prev) => !prev)}
                aria-expanded={audioHelpOpen}
                className="text-left text-[13.5px] font-medium text-[#2563eb] underline decoration-[#2563eb]/85 underline-offset-2 leading-[1.4] cursor-pointer hover:text-[#1d4ed8]"
              >
                <span className="inline-flex items-center justify-center w-4 h-4 rounded-[3px] bg-[#22c55e] text-white mr-1.5 align-[-3px]">
                  <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />
                </span>
                Click to learn how to change audio after download (if multiple languages)
              </button>

              {audioHelpOpen && (
                <div className="mt-2 rounded-lg bg-[#eff6ff] border border-[#bfdbfe] px-3 py-2 text-[12px] text-[#1e3a8a] leading-snug">
                  Open in <strong>VLC Player</strong> → tap <strong>Audio</strong> →{' '}
                  <strong>Audio Track</strong> → choose your preferred language.
                </div>
              )}
            </div>

            {/* Download Quality Option Rows (clean uniform rows, zero extra options) */}
            <div className="space-y-2.5 px-1 sm:px-2">
              {(() => {
                const links = (movie.downloadLinks || []).filter((d) =>
                  /^(\/|https?:\/\/)/i.test((d.url || '').trim())
                );
                if (links.length === 0) {
                  return (
                    <div className="rounded-xl bg-[#f1f5f9] border border-[#e2e8f0] px-4 py-3.5 text-center text-[13.5px] text-[#64748b]">
                      No downloading link has been added for this movie yet.
                    </div>
                  );
                }

                const orderedLinks = [...links].sort((a, b) => {
                  const resVal = (q: string) => {
                    const m = (q || '').match(/(\d{3,4})p/i);
                    return m ? Number(m[1]) : 9999;
                  };
                  return resVal(a.quality) - resVal(b.quality);
                });

                const getTierTag = (quality: string, label: string) => {
                  const q = (quality || '').toLowerCase();
                  if (q.includes('2160') || q.includes('4k')) return 'Ultra HD';
                  if (q.includes('1080')) return 'Full HD';
                  if (q.includes('720')) return 'High';
                  if (q.includes('480')) return 'SD';
                  if (/hd/i.test(label)) return 'Full HD';
                  return 'Direct';
                };

                return orderedLinks.map((dl, index) => {
                  const target = resolveDownloadTargetUrl(dl.url);
                  const downloadHref =
                    target.isLocalVideo && dl.videoId
                      ? buildVerifiedDownloadUrl(movie.id, dl.videoId, `/watch/${movie.id}`)
                      : target.href;
                  const tierTag = getTierTag(dl.quality, dl.label);
                  const rawQuality = (dl.quality || '').trim();
                  const shortLabel = (dl.label || '')
                    .replace(/^server\s*\d+\s*[-–—]\s*/i, '')
                    .trim();
                  const isDuplicateQuality =
                    rawQuality && shortLabel.toLowerCase().startsWith(rawQuality.toLowerCase());
                  const isGenericLabel = /^(download|direct download|link)$/i.test(shortLabel);
                  const displayText = rawQuality
                    ? shortLabel && !isGenericLabel
                      ? isDuplicateQuality
                        ? shortLabel
                        : `${rawQuality} - ${shortLabel}`
                      : rawQuality
                    : shortLabel || 'Download';

                  return (
                    <a
                      key={`${dl.label}-${index}`}
                      href={downloadHref}
                      target={target.isExternal ? '_blank' : undefined}
                      rel={target.isExternal ? 'noopener noreferrer' : undefined}
                      download={
                        !target.isExternal
                          ? `${cleanTitle.replace(/\s+/g, '_')}_${dl.quality || 'HD'}.mp4`
                          : undefined
                      }
                      onClick={() => {
                        if (target.isExternal) {
                          trackExternalDownloadClick(
                            movie.id,
                            dl.videoId || '',
                            `${cleanTitle}_${dl.quality || 'HD'}`,
                            `/watch/${movie.id}`
                          );
                        }
                        setDownloadOpen(false);
                        setAudioHelpOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-4 py-3 rounded-xl border border-[#e2e8f0] bg-[#f1f5f9] hover:bg-[#e2e8f0] text-[14.5px] sm:text-[15px] font-medium text-[#1e293b] transition-colors"
                    >
                      <span className="min-w-0 pr-3 truncate">{displayText}</span>
                      <span className="shrink-0 text-[#1e293b]">({tierTag})</span>
                    </a>
                  );
                });
              })()}
            </div>

            {/* Muted Footer Guidance */}
            <p className="text-center text-[12px] sm:text-[12.5px] text-[#64748b] leading-[1.45] px-1">
              If the download not start after click, wait a few minutes and try again. You can also try a different download option or watch online if needed.
            </p>

            {/* Full-Width Dark Navy Close Button */}
            <button
              type="button"
              onClick={() => {
                setDownloadOpen(false);
                setAudioHelpOpen(false);
              }}
              className="w-full py-2.5 sm:py-3 rounded-xl bg-[#0f172a] hover:bg-[#1e293b] text-white text-[15px] font-medium transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Report Issue Modal */}
      {reportOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setReportOpen(false);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-3 sm:p-4 overflow-y-auto"
        >
          <div className="w-full max-w-[390px] max-h-[calc(100dvh-24px)] overflow-y-auto bg-white text-[#0f172a] [color-scheme:light] rounded-xl p-4 sm:p-5 shadow-2xl space-y-3">
            {reportSubmitted ? (
              <div className="py-5 text-center space-y-2.5">
                <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                  <Check className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h2 id="report-modal-title" className="text-base font-bold text-[#0f172a]">
                    Report Sent Successfully
                  </h2>
                  <p className="text-xs text-[#475569]">
                    Thank you! Your report for {cleanTitle} has been sent to our team.
                  </p>
                </div>
              </div>
            ) : (
              <form onSubmit={handleReportSubmit} className="space-y-3">
                <div className="space-y-1">
                  <h2
                    id="report-modal-title"
                    className="text-[16px] font-bold text-[#0f172a] leading-snug"
                  >
                    Are you sure you want to report?
                  </h2>
                  <p className="text-[11.5px] text-[#475569] leading-[1.4]">
                    Please select or describe your issue. We try to fix problems in 14 to 24 hours. Sometimes it may take longer, so please wait patiently.
                  </p>
                </div>

                {/* Issue Checkboxes */}
                <div className="flex flex-wrap gap-1.5">
                  {REPORT_ISSUE_OPTIONS.map((issue) => {
                    const checked = selectedIssues.includes(issue);
                    return (
                      <label
                        key={issue}
                        className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-[11.5px] font-medium cursor-pointer transition-colors ${
                          checked
                            ? 'border-[#0f172a] bg-slate-50 text-[#0f172a]'
                            : 'border-slate-200 bg-white text-[#1e293b] hover:border-slate-300'
                        }`}
                      >
                        <span className="relative inline-flex items-center justify-center w-3.5 h-3.5 shrink-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleReportIssue(issue)}
                            className="peer appearance-none w-3.5 h-3.5 rounded-[3px] border border-[#64748b] bg-white checked:bg-[#0f172a] checked:border-[#0f172a] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0f172a]"
                          />
                          <Check
                            className="pointer-events-none absolute w-2.5 h-2.5 text-white opacity-0 peer-checked:opacity-100 stroke-[3]"
                            aria-hidden="true"
                          />
                        </span>
                        <span>{issue}</span>
                      </label>
                    );
                  })}
                </div>

                {/* Write other problem (Optional) */}
                <div className="space-y-1">
                  <label
                    htmlFor="report-notes"
                    className="block text-[12px] font-bold text-[#0f172a]"
                  >
                    Write other problem (Optional)
                  </label>
                  <textarea
                    id="report-notes"
                    rows={2}
                    value={reportNotes}
                    onChange={(e) => {
                      setReportError(null);
                      setReportNotes(e.target.value);
                    }}
                    placeholder="Write your problem here..."
                    className="w-full rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-[12.5px] text-[#0f172a] placeholder:text-slate-400 focus:outline-none focus:border-slate-400 resize-none"
                  />
                </div>

                {/* Your Email (optional) */}
                <div className="space-y-1">
                  <label
                    htmlFor="report-email"
                    className="block text-[12px] font-bold text-[#0f172a]"
                  >
                    Your Email (optional)
                  </label>
                  <input
                    id="report-email"
                    type="email"
                    value={reportEmail}
                    onChange={(e) => {
                      setReportError(null);
                      setReportEmail(e.target.value);
                    }}
                    placeholder="Enter email to receive update (optional)"
                    className="w-full rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-[12.5px] text-[#0f172a] placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
                  />
                </div>

                {/* Save this email for next time */}
                <label className="inline-flex items-center gap-2 text-[12px] text-[#334155] cursor-pointer">
                  <span className="relative inline-flex items-center justify-center w-3.5 h-3.5 shrink-0">
                    <input
                      type="checkbox"
                      checked={saveReportEmail}
                      onChange={(e) => setSaveReportEmail(e.target.checked)}
                      className="peer appearance-none w-3.5 h-3.5 rounded-[3px] border border-[#64748b] bg-white checked:bg-[#0f172a] checked:border-[#0f172a] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#0f172a]"
                    />
                    <Check
                      className="pointer-events-none absolute w-2.5 h-2.5 text-white opacity-0 peer-checked:opacity-100 stroke-[3]"
                      aria-hidden="true"
                    />
                  </span>
                  <span>Save this email for next time</span>
                </label>

                {reportError && (
                  <p
                    role="alert"
                    className="rounded-md bg-rose-50 border border-rose-200 px-2.5 py-1.5 text-[11.5px] font-medium text-rose-700"
                  >
                    {reportError}
                  </p>
                )}

                <div className="flex items-center gap-2.5 pt-0.5">
                  <button
                    type="submit"
                    disabled={reportSubmitting}
                    className="px-5 py-2 rounded-md bg-[#e11d48] hover:bg-[#be123c] text-white text-[13px] font-semibold transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {reportSubmitting ? 'Sending...' : 'Report'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportOpen(false)}
                    className="px-5 py-2 rounded-md bg-[#111827] hover:bg-[#1e293b] text-white text-[13px] font-semibold transition-colors cursor-pointer"
                  >
                    No, close
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
