import React, { useState } from 'react';
import { CheckCircle2, Home, Send, X } from 'lucide-react';
import { publicApi } from '../services/adminApi';

interface NoResultsViewProps {
  query?: string;
  onExploreMore: () => void;
}

// Deterministic scattered stars matching the dark space empty-state design
const STARS: ReadonlyArray<{ left: number; top: number; size: number; opacity: number }> = [
  { left: 2.3, top: 7.4, size: 3.5, opacity: 0.92 },
  { left: 7.1, top: 18.2, size: 3, opacity: 0.85 },
  { left: 11.4, top: 6.1, size: 2, opacity: 0.65 },
  { left: 15.8, top: 24.5, size: 2.5, opacity: 0.78 },
  { left: 21.2, top: 12.7, size: 2, opacity: 0.7 },
  { left: 26.7, top: 4.8, size: 3.5, opacity: 0.9 },
  { left: 32.1, top: 20.4, size: 2, opacity: 0.55 },
  { left: 37.9, top: 8.6, size: 4, opacity: 0.95 },
  { left: 43.2, top: 15.1, size: 2, opacity: 0.6 },
  { left: 48.6, top: 6.9, size: 3.5, opacity: 0.88 },
  { left: 53.8, top: 22.3, size: 2.5, opacity: 0.72 },
  { left: 59.4, top: 11.5, size: 2, opacity: 0.65 },
  { left: 64.9, top: 5.7, size: 3, opacity: 0.82 },
  { left: 70.6, top: 18.9, size: 2, opacity: 0.58 },
  { left: 76.2, top: 9.2, size: 3.5, opacity: 0.9 },
  { left: 82.5, top: 21.7, size: 2.5, opacity: 0.8 },
  { left: 88.1, top: 7.8, size: 3, opacity: 0.88 },
  { left: 93.7, top: 16.4, size: 2, opacity: 0.68 },
  { left: 97.4, top: 11.2, size: 3, opacity: 0.85 },
  { left: 4.2, top: 36.8, size: 2.5, opacity: 0.75 },
  { left: 9.6, top: 48.3, size: 2, opacity: 0.62 },
  { left: 14.3, top: 58.6, size: 3, opacity: 0.84 },
  { left: 19.7, top: 42.1, size: 2, opacity: 0.55 },
  { left: 24.5, top: 67.4, size: 3.5, opacity: 0.92 },
  { left: 29.8, top: 33.9, size: 2, opacity: 0.66 },
  { left: 34.4, top: 52.8, size: 3, opacity: 0.82 },
  { left: 39.2, top: 74.1, size: 2, opacity: 0.58 },
  { left: 45.7, top: 28.5, size: 3, opacity: 0.86 },
  { left: 50.9, top: 41.2, size: 2, opacity: 0.7 },
  { left: 56.1, top: 61.9, size: 2, opacity: 0.52 },
  { left: 61.8, top: 31.6, size: 3, opacity: 0.85 },
  { left: 67.3, top: 49.4, size: 2, opacity: 0.62 },
  { left: 72.9, top: 38.7, size: 3.5, opacity: 0.9 },
  { left: 78.4, top: 64.2, size: 2.5, opacity: 0.78 },
  { left: 84.2, top: 46.5, size: 2, opacity: 0.64 },
  { left: 89.6, top: 57.3, size: 3.5, opacity: 0.9 },
  { left: 95.1, top: 43.8, size: 2.5, opacity: 0.74 },
  { left: 3.5, top: 82.6, size: 2, opacity: 0.6 },
  { left: 8.8, top: 91.4, size: 3.5, opacity: 0.9 },
  { left: 16.4, top: 86.2, size: 2, opacity: 0.58 },
  { left: 22.9, top: 94.1, size: 3, opacity: 0.82 },
  { left: 31.2, top: 88.7, size: 2.5, opacity: 0.76 },
  { left: 38.6, top: 93.3, size: 2, opacity: 0.6 },
  { left: 47.4, top: 85.9, size: 3, opacity: 0.86 },
  { left: 55.2, top: 91.8, size: 2, opacity: 0.62 },
  { left: 63.7, top: 87.3, size: 2.5, opacity: 0.75 },
  { left: 71.5, top: 95.1, size: 3, opacity: 0.88 },
  { left: 79.8, top: 84.4, size: 2, opacity: 0.65 },
  { left: 86.9, top: 92.2, size: 3.5, opacity: 0.9 },
  { left: 94.3, top: 89.5, size: 2, opacity: 0.7 },
  { left: 13.1, top: 31.2, size: 1.5, opacity: 0.45 },
  { left: 28.3, top: 79.4, size: 1.5, opacity: 0.48 },
  { left: 42.1, top: 65.8, size: 1.5, opacity: 0.42 },
  { left: 58.6, top: 26.3, size: 1.5, opacity: 0.5 },
  { left: 74.2, top: 77.5, size: 1.5, opacity: 0.46 },
  { left: 85.7, top: 34.1, size: 1.5, opacity: 0.44 },
  { left: 91.8, top: 71.6, size: 1.5, opacity: 0.5 },
  { left: 6.4, top: 69.5, size: 1.5, opacity: 0.46 },
  { left: 35.7, top: 14.3, size: 1.5, opacity: 0.48 },
  { left: 66.2, top: 13.8, size: 1.5, opacity: 0.42 },
];

export const NoResultsView: React.FC<NoResultsViewProps> = ({
  query = '',
  onExploreMore,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [reqTitle, setReqTitle] = useState(query);
  const [reqLanguage, setReqLanguage] = useState('');
  const [reqYear, setReqYear] = useState('');
  const [reqDetails, setReqDetails] = useState('');
  const [reqEmail, setReqEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const openRequestModal = () => {
    setReqTitle(query);
    setReqLanguage('');
    setReqYear('');
    setReqDetails('');
    setReqEmail('');
    setError(null);
    setSubmitted(false);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!reqTitle.trim()) {
      setError('Please enter the movie or show title.');
      return;
    }
    setSubmitting(true);
    try {
      await publicApi.submitContentRequest({
        title: reqTitle.trim(),
        language: reqLanguage.trim(),
        year: reqYear.trim(),
        details: reqDetails.trim(),
        email: reqEmail.trim(),
      });
      setSubmitted(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to send your request right now.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="No search results"
      className="relative w-full min-h-[430px] sm:min-h-[500px] overflow-hidden bg-[#1a212c] flex items-center justify-center px-5 py-16 text-center"
    >
      {/* Scattered Starfield Background */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {STARS.map((star, idx) => (
          <span
            key={idx}
            className="absolute rounded-full bg-white"
            style={{
              left: `${star.left}%`,
              top: `${star.top}%`,
              width: `${star.size}px`,
              height: `${star.size}px`,
              opacity: star.opacity,
              boxShadow: star.size >= 3 ? '0 0 6px rgba(255,255,255,0.65)' : undefined,
            }}
          />
        ))}
      </div>

      {/* Centered Content */}
      <div className="relative z-10 max-w-2xl mx-auto flex flex-col items-center">
        <h2 className="font-display text-2xl sm:text-[28px] font-bold text-white tracking-tight">
          No results found.
        </h2>

        <p className="mt-2.5 text-xs sm:text-sm text-[#e2e8f0] leading-relaxed max-w-[660px]">
          Please double check the search keyword spelling and try again. For 100% best
          results, use the exact original title. Tip: You can search on Google to find
          the correct title.
        </p>

        <button
          type="button"
          onClick={openRequestModal}
          className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#121821] hover:bg-[#192230] border border-white/10 text-sm font-semibold text-white transition-colors cursor-pointer"
        >
          <Send className="w-4 h-4 text-[#e2e8f0]" aria-hidden="true" />
          <span>Request content</span>
        </button>

        <p className="mt-10 text-xs sm:text-sm text-[#e2e8f0] leading-relaxed">
          For exploring full site and more content, click the button below to go to our
          home page.
        </p>

        <button
          type="button"
          onClick={onExploreMore}
          className="mt-3.5 inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-transparent hover:bg-white/10 border border-white/25 text-sm font-semibold text-white transition-colors cursor-pointer"
        >
          <Home className="w-4 h-4 text-white" aria-hidden="true" />
          <span>Explore More Content</span>
        </button>
      </div>

      {/* Request Content Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="request-content-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 text-left"
        >
          <div className="w-full max-w-md rounded-xl bg-[#131a29] border border-white/15 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <h3
                id="request-content-title"
                className="font-display text-base font-bold text-[#f8fafc]"
              >
                Request Content
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close request modal"
                className="p-1.5 rounded-lg text-[#94a3b8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {submitted ? (
              <div className="py-5 text-center space-y-3">
                <CheckCircle2
                  className="w-10 h-10 text-[#14b8a6] mx-auto"
                  aria-hidden="true"
                />
                <p className="text-sm font-semibold text-[#f8fafc]">
                  Request sent successfully!
                </p>
                <p className="text-xs text-[#94a3b8]">
                  Thank you — we received your request for &ldquo;{reqTitle.trim()}&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="mt-2 px-5 py-2 rounded-lg bg-[#14b8a6] hover:brightness-110 text-xs font-bold text-[#0e131f] cursor-pointer"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="space-y-1">
                  <label
                    htmlFor="req-movie-title"
                    className="block text-xs font-semibold text-[#cbd5e1]"
                  >
                    Movie / Series Title *
                  </label>
                  <input
                    id="req-movie-title"
                    type="text"
                    required
                    value={reqTitle}
                    onChange={(e) => setReqTitle(e.target.value)}
                    placeholder="Enter exact movie or series title"
                    className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="req-year"
                      className="block text-xs font-semibold text-[#cbd5e1]"
                    >
                      Year (Optional)
                    </label>
                    <input
                      id="req-year"
                      type="text"
                      value={reqYear}
                      onChange={(e) => setReqYear(e.target.value)}
                      placeholder="e.g. 2026"
                      className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="req-language"
                      className="block text-xs font-semibold text-[#cbd5e1]"
                    >
                      Language (Optional)
                    </label>
                    <input
                      id="req-language"
                      type="text"
                      value={reqLanguage}
                      onChange={(e) => setReqLanguage(e.target.value)}
                      placeholder="e.g. Hindi"
                      className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="req-details"
                    className="block text-xs font-semibold text-[#cbd5e1]"
                  >
                    Additional Details (Optional)
                  </label>
                  <textarea
                    id="req-details"
                    rows={2}
                    value={reqDetails}
                    onChange={(e) => setReqDetails(e.target.value)}
                    placeholder="Season/episode or actor name..."
                    className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none resize-none"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="req-email"
                    className="block text-xs font-semibold text-[#cbd5e1]"
                  >
                    Your Email (Optional)
                  </label>
                  <input
                    id="req-email"
                    type="email"
                    value={reqEmail}
                    onChange={(e) => setReqEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-lg bg-[#0e131f] border border-white/10 focus:border-[#14b8a6] px-3 py-2 text-xs text-[#f8fafc] focus:outline-none"
                  />
                </div>

                {error && (
                  <p role="alert" className="text-xs text-red-400">
                    {error}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 rounded-lg bg-[#1b2436] text-xs font-semibold text-[#cbd5e1] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-4 py-2 rounded-lg bg-[#14b8a6] hover:brightness-110 text-xs font-bold text-[#0e131f] cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? 'Sending...' : 'Submit Request'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
