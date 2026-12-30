import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Film,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  syncMoviesBatchToCloud,
  waitForCloudOwnerConnection,
} from '../../lib/catalogSync';
import {
  clearPendingCloudMovieIds,
  markMoviesPendingCloudSync,
} from '../../utils/movieCloudPayload';
import { adminApi } from '../../services/adminApi';
import { AdminHomepageSection } from '../../types/admin';
import { sanitizeSafeImageSrc } from '../../utils/adminLogic';
import {
  buildRowsFromCsvSheet,
  buildSampleMovieCsv,
  type CsvColumnMapping,
  type CsvImportMovieRow,
  looksLikeMovieId,
  parseRawCsvSheet,
  type RawCsvSheet,
} from '../../utils/csvMovieImport';

interface AdminCsvImportModalProps {
  open: boolean;
  existingTitles: string[];
  availableSections?: AdminHomepageSection[];
  onClose: () => void;
  onImported: (count: number, cloudSynced?: boolean) => void;
}

const FALLBACK_SECTION_OPTIONS = [
  { id: 'recently-added', label: 'Recently Added & Updated', isActive: true },
  { id: 'hollywood', label: 'Hollywood Latest Releases', isActive: true },
  { id: 'bollywood', label: 'Bollywood Latest Releases', isActive: true },
  { id: 'south-regional', label: 'South & Regional Dubbed', isActive: true },
  { id: 'trending', label: 'Top Trending Content', isActive: true },
];

const MAX_IMPORT_ROWS = 100;
const LOOKUP_BATCH_SIZE = 8;

export const AdminCsvImportModal: React.FC<AdminCsvImportModalProps> = ({
  open,
  existingTitles,
  availableSections,
  onClose,
  onImported,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cancelSearchRef = useRef(false);

  const [csvSheet, setCsvSheet] = useState<RawCsvSheet | null>(null);
  const [columnMap, setColumnMap] = useState<CsvColumnMapping | null>(null);
  const [rows, setRows] = useState<CsvImportMovieRow[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [pasteText, setPasteText] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);

  const [defaultPublishStatus, setDefaultPublishStatus] = useState<'draft' | 'published'>('draft');
  const [defaultLanguage, setDefaultLanguage] = useState('Hindi + English');
  const [defaultSection, setDefaultSection] = useState('recently-added');
  const [liveSections, setLiveSections] = useState<AdminHomepageSection[]>(
    availableSections || []
  );
  const [sectionsLoaded, setSectionsLoaded] = useState(
    Boolean(availableSections && availableSections.length > 0)
  );

  const [searching, setSearching] = useState(false);
  const [searchProgress, setSearchProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (availableSections && availableSections.length > 0) {
      setLiveSections(availableSections);
      setSectionsLoaded(true);
    }
    let cancelled = false;
    adminApi
      .getSections()
      .then((res) => {
        if (!cancelled && Array.isArray(res.sections)) {
          setLiveSections(res.sections);
          setSectionsLoaded(true);
        }
      })
      .catch(() => {
        // Keep existing/fallback sections if fetch fails
      });
    return () => {
      cancelled = true;
    };
  }, [open, availableSections]);

  const sectionOptions = useMemo(() => {
    const source = sectionsLoaded ? liveSections : availableSections || [];
    if (source.length === 0) {
      return FALLBACK_SECTION_OPTIONS;
    }
    const sorted = source.slice().sort((a, b) => a.sortOrder - b.sortOrder);
    const seen = new Set<string>();
    const options: Array<{ id: string; label: string; isActive: boolean }> = [];
    for (const sec of sorted) {
      const id = (sec.ruleType === 'section' ? sec.ruleValue || sec.id : sec.id).trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      options.push({
        id,
        label: sec.isActive ? sec.title : `${sec.title} (Hidden)`,
        isActive: sec.isActive,
      });
    }
    return options.length > 0 ? options : FALLBACK_SECTION_OPTIONS;
  }, [sectionsLoaded, liveSections, availableSections]);

  useEffect(() => {
    if (!open || sectionOptions.length === 0) return;
    if (!sectionOptions.some((opt) => opt.id === defaultSection)) {
      setDefaultSection(sectionOptions[0].id);
    }
  }, [open, sectionOptions, defaultSection]);

  if (!open) return null;

  const resetAll = () => {
    cancelSearchRef.current = true;
    setCsvSheet(null);
    setColumnMap(null);
    setRows([]);
    setWarnings([]);
    setError(null);
    setExpandedRowId(null);
    setPasteText('');
    setShowPasteBox(false);
    setSearching(false);
    setSearchProgress({ done: 0, total: 0 });
  };

  const handleClose = () => {
    if (importing) return;
    cancelSearchRef.current = true;
    onClose();
  };

  const rebuildRowsFromSheet = (sheet: RawCsvSheet, nextMap: CsvColumnMapping) => {
    const built = buildRowsFromCsvSheet(sheet, nextMap, existingTitles, MAX_IMPORT_ROWS);
    setColumnMap(nextMap);
    if (built.error) {
      setError(built.error);
      setWarnings(built.warnings);
      setRows([]);
      return;
    }
    setError(null);
    setRows(built.rows);
    setWarnings(built.warnings);
  };

  const applyCsvText = (text: string) => {
    setError(null);
    const sheet = parseRawCsvSheet(text);
    if (sheet.error) {
      setError(sheet.error);
      setWarnings(sheet.warnings);
      setCsvSheet(null);
      setColumnMap(null);
      setRows([]);
      return;
    }
    setCsvSheet(sheet);
    setShowPasteBox(false);
    rebuildRowsFromSheet(sheet, sheet.detectedMap);
  };

  const handleColumnMapChange = (key: keyof CsvColumnMapping, value: number) => {
    if (!csvSheet || !columnMap || searching) return;
    const nextMap: CsvColumnMapping = { ...columnMap, [key]: value };
    rebuildRowsFromSheet(csvSheet, nextMap);
  };

  const handleFileChange = async (file: File | undefined | null) => {
    if (!file) return;
    if (!/\.csv|\.txt|\.tsv$/i.test(file.name) && file.type && !/csv|text|tab/i.test(file.type)) {
      setError('Please upload a .csv file.');
      return;
    }
    try {
      const text = await file.text();
      applyCsvText(text);
    } catch {
      setError('Unable to read the selected CSV file.');
    }
  };

  const handleDownloadSample = () => {
    const csv = buildSampleMovieCsv();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'movies-import-template.csv';
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 100);
  };

  const updateRow = (id: string, patch: Partial<CsvImportMovieRow>) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const next = { ...r, ...patch };
        if (typeof patch.title === 'string') {
          next.idLikeWarning = looksLikeMovieId(patch.title);
        }
        return next;
      })
    );
  };

  const removeRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const runLookupForRows = async (targetRows: CsvImportMovieRow[]) => {
    const validRows = targetRows.filter((r) => r.title.trim().length > 0 && !looksLikeMovieId(r.title));
    if (targetRows.length === 0) return;
    if (validRows.length === 0) {
      setError(
        'Selected titles look like IDs (e.g. 1798280355-8). Please pick the correct Movie Title column above first.'
      );
      return;
    }

    cancelSearchRef.current = false;
    setSearching(true);
    setError(null);
    setSearchProgress({ done: 0, total: validRows.length });

    let done = 0;

    try {
      for (let i = 0; i < validRows.length; i += LOOKUP_BATCH_SIZE) {
        if (cancelSearchRef.current) break;
        const batch = validRows.slice(i, i + LOOKUP_BATCH_SIZE);
        const batchIds = new Set(batch.map((b) => b.id));

        setRows((prev) =>
          prev.map((r) =>
            batchIds.has(r.id) ? { ...r, lookupStatus: 'searching', lookupError: undefined } : r
          )
        );

        try {
          const response = await adminApi.lookupMovieMetadata(
            batch.map((b) => ({ id: b.id, title: b.title, year: b.year }))
          );

          const resultsMap = new Map(response.results.map((res) => [res.id, res]));
          const errorsMap = new Map(response.errors.map((err) => [err.id, err.error]));

          setRows((prev) =>
            prev.map((r) => {
              const found = resultsMap.get(r.id);
              if (found) {
                return {
                  ...r,
                  releasedDate: found.releasedDate || r.releasedDate,
                  duration: found.duration || r.duration,
                  imdbRating: found.imdbRating || r.imdbRating,
                  director: found.director || r.director,
                  country: found.country || r.country,
                  cast: found.cast || r.cast,
                  genres: found.genres.length > 0 ? found.genres : r.genres,
                  description: found.description || r.description,
                  languageLabel: r.languageLabel || found.languageLabel || '',
                  posterUrl: r.posterUrl || found.posterUrl || '',
                  sources: found.sources,
                  lookupStatus: found.found ? 'found' : 'not-found',
                  lookupError: found.found ? undefined : 'No exact match confirmed online',
                };
              }
              const rowErr = errorsMap.get(r.id);
              if (rowErr) {
                return { ...r, lookupStatus: 'error', lookupError: rowErr };
              }
              return r;
            })
          );
        } catch (batchErr) {
          const msg = batchErr instanceof Error ? batchErr.message : 'Search request failed.';
          setRows((prev) =>
            prev.map((r) =>
              batchIds.has(r.id) ? { ...r, lookupStatus: 'error', lookupError: msg } : r
            )
          );
          setError(msg);
          break;
        }

        done += batch.length;
        setSearchProgress({ done, total: validRows.length });
      }
    } finally {
      setSearching(false);
    }
  };

  const handleImportSelected = async () => {
    const selectedRows = rows.filter((r) => r.selected && r.title.trim().length > 0);
    if (selectedRows.length === 0) {
      setError('Select at least one movie to import.');
      return;
    }

    const idOnlyRows = selectedRows.filter((r) => looksLikeMovieId(r.title));
    if (idOnlyRows.length === selectedRows.length) {
      setError(
        'Selected rows look like IDs instead of movie names. Please choose the real Movie Title column above.'
      );
      return;
    }

    setImporting(true);
    setError(null);
    try {
      const res = await adminApi.bulkImportMovies({
        defaultPublishStatus,
        defaultLanguage: defaultLanguage.trim() || 'Hindi + English',
        defaultSections: [defaultSection],
        movies: selectedRows.map((r) => ({
          title: r.title.trim(),
          year: r.year,
          quality: r.quality,
          releasedDate: r.releasedDate.trim(),
          duration: r.duration.trim(),
          imdbRating: r.imdbRating.trim(),
          director: r.director.trim(),
          country: r.country.trim(),
          cast: r.cast.trim(),
          genres: r.genres,
          description: r.description.trim(),
          languageLabel: r.languageLabel.trim(),
          posterUrl: r.posterUrl.trim(),
        })),
      });

      let cloudSynced = false;
      if (res.ids.length > 0) {
        const cloudReady = await waitForCloudOwnerConnection();
        if (cloudReady) {
          let createdMovies = Array.isArray(res.movies) ? res.movies : [];
          if (createdMovies.length === 0) {
            const fresh = await adminApi.getMovies({ pageSize: 500 });
            const idSet = new Set(res.ids);
            createdMovies = (fresh.items || []).filter((m) => idSet.has(m.id));
          }
          if (createdMovies.length > 0) {
            try {
              const syncedCount = await syncMoviesBatchToCloud(createdMovies);
              if (syncedCount > 0) {
                clearPendingCloudMovieIds(createdMovies.map((m) => m.id));
                cloudSynced = true;
              } else {
                markMoviesPendingCloudSync(res.ids);
              }
            } catch (cloudErr) {
              markMoviesPendingCloudSync(res.ids);
              throw new Error(
                cloudErr instanceof Error
                  ? `Movies saved locally & queued for retry, but Cloud sync failed: ${cloudErr.message}`
                  : 'Movies saved locally, but Cloud sync failed. Click Cloud Sync to retry.'
              );
            }
          } else {
            markMoviesPendingCloudSync(res.ids);
          }
        } else {
          markMoviesPendingCloudSync(res.ids);
        }
      }

      onImported(res.count, cloudSynced);
      resetAll();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import movies.');
    } finally {
      setImporting(false);
    }
  };

  const selectedCount = rows.filter((r) => r.selected).length;
  const foundCount = rows.filter((r) => r.lookupStatus === 'found').length;
  const idWarningCount = rows.filter((r) => r.idLikeWarning).length;

  const renderColOptionLabel = (header: string, colIdx: number) => {
    const sampleVal = String(csvSheet?.dataRows[0]?.[colIdx] || '').trim();
    const shortSample = sampleVal.length > 22 ? `${sampleVal.slice(0, 22)}...` : sampleVal;
    return shortSample ? `${header} (${shortSample})` : header;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-import-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-2.5 sm:p-5 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="w-full max-w-6xl max-h-[calc(100dvh-28px)] flex flex-col rounded-2xl bg-[#131a29] border border-white/15 shadow-2xl overflow-hidden text-[#f8fafc]">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0 bg-[#0e131f]/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#14b8a6]/15 border border-[#14b8a6]/30 flex items-center justify-center text-[#14b8a6] shrink-0">
              <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="csv-import-title" className="font-display text-base sm:text-lg font-bold truncate">
                Bulk CSV Movie Import
              </h2>
              <p className="text-[11px] sm:text-xs text-[#94a3b8] truncate">
                Upload up to {MAX_IMPORT_ROWS} movies — smart column mapping + fast batch auto-search
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={importing}
            aria-label="Close CSV import dialog"
            className="p-1.5 rounded-lg bg-[#1b2436] hover:bg-[#233048] text-[#cbd5e1] cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {error && (
            <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-300">
              {error}
            </div>
          )}

          {warnings.length > 0 && (
            <div className="rounded-xl bg-[#f5b915]/10 border border-[#f5b915]/30 px-4 py-2.5 text-xs text-[#fde68a] space-y-0.5">
              {warnings.slice(0, 4).map((w, i) => (
                <p key={i} className="flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{w}</span>
                </p>
              ))}
              {warnings.length > 4 && (
                <p className="text-[11px] opacity-80">+{warnings.length - 4} more notice(s)</p>
              )}
            </div>
          )}

          {!csvSheet || !columnMap ? (
            <div className="space-y-4">
              {/* Dropzone */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleFileChange(e.dataTransfer.files?.[0]);
                }}
                className="rounded-2xl border-2 border-dashed border-white/15 hover:border-[#14b8a6]/50 bg-[#0e131f]/70 p-8 sm:p-10 text-center space-y-4 transition-colors"
              >
                <div className="w-12 h-12 rounded-2xl bg-[#1b2436] border border-white/10 flex items-center justify-center mx-auto text-[#14b8a6]">
                  <Upload className="w-6 h-6" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm sm:text-base font-bold text-[#f8fafc]">
                    Upload your CSV file (up to {MAX_IMPORT_ROWS} movies)
                  </p>
                  <p className="text-xs text-[#94a3b8]">
                    Supports comma, semicolon, or tab CSVs with any column order — Poster URLs are kept automatically.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#14b8a6] hover:brightness-110 text-[#0e131f] text-xs font-bold cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Choose CSV File</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadSample}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1b2436] hover:bg-[#233048] border border-white/10 text-xs font-semibold text-[#cbd5e1] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#f5b915]" aria-hidden="true" />
                    <span>Download Sample CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPasteBox((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1b2436] hover:bg-[#233048] border border-white/10 text-xs font-semibold text-[#cbd5e1] cursor-pointer"
                  >
                    <span>Paste CSV Text</span>
                  </button>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.tsv,text/csv,text/tab-separated-values"
                  className="hidden"
                  onChange={(e) => {
                    void handleFileChange(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </div>

              {showPasteBox && (
                <div className="rounded-xl bg-[#0e131f] border border-white/10 p-4 space-y-3">
                  <textarea
                    rows={5}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder={`Movie Title,Year,Quality\nInterstellar,2014,HD\nJawan,2023,HD`}
                    className="w-full rounded-lg bg-[#131a29] border border-white/10 px-3 py-2 text-xs font-mono text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => applyCsvText(pasteText)}
                      className="px-4 py-2 rounded-lg bg-[#f5b915] text-[#0e131f] text-xs font-bold cursor-pointer"
                    >
                      Load Rows
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Interactive Column Mapping Bar */}
              <div className="rounded-xl bg-[#161f33] border border-[#14b8a6]/30 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#14b8a6]">
                    Column Mapping — verify which CSV column matches each field
                  </p>
                  <span className="text-[10.5px] text-[#94a3b8]">
                    {csvSheet.dataRows.length} rows detected · {csvSheet.headers.length} columns
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <label className="space-y-1">
                    <span className="block text-[10.5px] font-semibold text-[#f8fafc]">
                      Movie Title *
                    </span>
                    <select
                      aria-label="Movie Title column"
                      disabled={searching || importing}
                      value={columnMap.titleIdx}
                      onChange={(e) => handleColumnMapChange('titleIdx', Number(e.target.value))}
                      className={`w-full rounded-lg bg-[#0e131f] border px-2 py-1.5 text-xs text-[#f8fafc] ${
                        idWarningCount > 0 ? 'border-[#f5b915]' : 'border-white/15'
                      }`}
                    >
                      {csvSheet.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {renderColOptionLabel(h, i)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="block text-[10.5px] font-semibold text-[#94a3b8]">
                      Year
                    </span>
                    <select
                      aria-label="Year column"
                      disabled={searching || importing}
                      value={columnMap.yearIdx}
                      onChange={(e) => handleColumnMapChange('yearIdx', Number(e.target.value))}
                      className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-2 py-1.5 text-xs text-[#f8fafc]"
                    >
                      <option value={-1}>— Not mapped —</option>
                      {csvSheet.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {renderColOptionLabel(h, i)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="block text-[10.5px] font-semibold text-[#94a3b8]">
                      Quality
                    </span>
                    <select
                      aria-label="Quality column"
                      disabled={searching || importing}
                      value={columnMap.qualityIdx}
                      onChange={(e) => handleColumnMapChange('qualityIdx', Number(e.target.value))}
                      className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-2 py-1.5 text-xs text-[#f8fafc]"
                    >
                      <option value={-1}>— Default HD —</option>
                      {csvSheet.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {renderColOptionLabel(h, i)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="block text-[10.5px] font-semibold text-[#94a3b8]">
                      Poster URL
                    </span>
                    <select
                      aria-label="Poster URL column"
                      disabled={searching || importing}
                      value={columnMap.posterIdx}
                      onChange={(e) => handleColumnMapChange('posterIdx', Number(e.target.value))}
                      className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-2 py-1.5 text-xs text-[#f8fafc]"
                    >
                      <option value={-1}>— None —</option>
                      {csvSheet.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {renderColOptionLabel(h, i)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1 col-span-2 sm:col-span-1">
                    <span className="block text-[10.5px] font-semibold text-[#94a3b8]">
                      Language
                    </span>
                    <select
                      aria-label="Language column"
                      disabled={searching || importing}
                      value={columnMap.languageIdx}
                      onChange={(e) => handleColumnMapChange('languageIdx', Number(e.target.value))}
                      className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-2 py-1.5 text-xs text-[#f8fafc]"
                    >
                      <option value={-1}>— Use default —</option>
                      {csvSheet.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {renderColOptionLabel(h, i)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              {/* Batch Defaults + Auto Search Toolbar */}
              <div className="rounded-xl bg-[#0e131f]/80 border border-white/10 p-3.5 flex flex-wrap items-end justify-between gap-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1 min-w-[260px]">
                  <label className="space-y-1">
                    <span className="block text-[10.5px] font-semibold text-[#94a3b8] uppercase tracking-wider">
                      Save As
                    </span>
                    <select
                      value={defaultPublishStatus}
                      onChange={(e) =>
                        setDefaultPublishStatus(e.target.value === 'published' ? 'published' : 'draft')
                      }
                      className="w-full rounded-lg bg-[#131a29] border border-white/10 px-2.5 py-1.5 text-xs text-[#f8fafc]"
                    >
                      <option value="draft">Draft (add links later)</option>
                      <option value="published">Published immediately</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="block text-[10.5px] font-semibold text-[#94a3b8] uppercase tracking-wider">
                      Default Language
                    </span>
                    <input
                      type="text"
                      value={defaultLanguage}
                      onChange={(e) => setDefaultLanguage(e.target.value)}
                      className="w-full rounded-lg bg-[#131a29] border border-white/10 px-2.5 py-1.5 text-xs text-[#f8fafc]"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="block text-[10.5px] font-semibold text-[#94a3b8] uppercase tracking-wider">
                      Default Section
                    </span>
                    <select
                      value={defaultSection}
                      onChange={(e) => setDefaultSection(e.target.value)}
                      className="w-full rounded-lg bg-[#131a29] border border-white/10 px-2.5 py-1.5 text-xs text-[#f8fafc]"
                    >
                      {sectionOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={searching || importing || rows.length === 0}
                    onClick={() => void runLookupForRows(rows.filter((r) => r.selected))}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#f5b915] hover:brightness-110 text-[#0e131f] text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {searching ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        <span className="tabular-nums">
                          Searching {searchProgress.done}/{searchProgress.total}...
                        </span>
                      </>
                    ) : (
                      <>
                        <Search className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Auto-Search All Details</span>
                      </>
                    )}
                  </button>

                  {searching && (
                    <button
                      type="button"
                      onClick={() => {
                        cancelSearchRef.current = true;
                      }}
                      className="px-3 py-2 rounded-xl bg-[#1b2436] border border-white/10 text-xs font-semibold text-[#cbd5e1] cursor-pointer"
                    >
                      Stop
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={searching || importing}
                    onClick={resetAll}
                    className="px-3 py-2 rounded-xl bg-[#1b2436] hover:bg-[#233048] border border-white/10 text-xs font-semibold text-[#cbd5e1] cursor-pointer disabled:opacity-50"
                  >
                    Change CSV
                  </button>
                </div>
              </div>

              {/* Editable Preview Table */}
              {rows.length > 0 && (
                <div className="rounded-xl border border-white/10 overflow-hidden bg-[#0e131f]/50">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#0e131f] border-b border-white/10 text-[10.5px] uppercase tracking-wider text-[#94a3b8]">
                          <th className="py-2.5 px-2.5 w-8">
                            <input
                              type="checkbox"
                              aria-label="Select all CSV rows"
                              checked={rows.length > 0 && selectedCount === rows.length}
                              onChange={(e) =>
                                setRows((prev) =>
                                  prev.map((r) => ({ ...r, selected: e.target.checked }))
                                )
                              }
                              className="accent-[#14b8a6]"
                            />
                          </th>
                          <th className="py-2.5 px-2.5 min-w-[215px]">Movie Title</th>
                          <th className="py-2.5 px-2 w-[88px]">Year</th>
                          <th className="py-2.5 px-2 w-[104px]">Quality</th>
                          <th className="py-2.5 px-2 min-w-[122px]">Release Date</th>
                          <th className="py-2.5 px-2 w-[88px]">Duration</th>
                          <th className="py-2.5 px-2 w-[68px]">IMDb</th>
                          <th className="py-2.5 px-2 min-w-[180px]">Cast</th>
                          <th className="py-2.5 px-2 w-[96px]">Status</th>
                          <th className="py-2.5 px-2 text-right w-[84px]">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5">
                        {rows.map((row) => {
                          const isExpanded = expandedRowId === row.id;
                          const safePoster = sanitizeSafeImageSrc(row.posterUrl);
                          return (
                            <React.Fragment key={row.id}>
                              <tr
                                className={
                                  row.idLikeWarning
                                    ? 'bg-[#f5b915]/5'
                                    : row.selected
                                      ? 'bg-[#131a29]/60'
                                      : 'opacity-50'
                                }
                              >
                                <td className="py-2 px-2.5">
                                  <input
                                    type="checkbox"
                                    aria-label={`Select ${row.title}`}
                                    checked={row.selected}
                                    onChange={(e) =>
                                      updateRow(row.id, { selected: e.target.checked })
                                    }
                                    className="accent-[#14b8a6]"
                                  />
                                </td>
                                <td className="py-2 px-2.5">
                                  <div className="flex items-center gap-2">
                                    {safePoster ? (
                                      <img
                                        src={safePoster}
                                        alt=""
                                        className="w-7 h-10 rounded object-cover bg-[#1a2232] shrink-0 border border-white/10"
                                      />
                                    ) : (
                                      <div className="w-7 h-10 rounded bg-[#1a2232] border border-white/10 flex items-center justify-center text-[#64748b] shrink-0">
                                        <Film className="w-3.5 h-3.5" aria-hidden="true" />
                                      </div>
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <input
                                        type="text"
                                        value={row.title}
                                        onChange={(e) => updateRow(row.id, { title: e.target.value })}
                                        className={`w-full rounded bg-[#1a2232] border px-2 py-1 text-xs text-[#f8fafc] ${
                                          row.idLikeWarning ? 'border-[#f5b915]' : 'border-white/10'
                                        }`}
                                      />
                                      {row.idLikeWarning && (
                                        <span className="text-[10px] text-[#f5b915] block mt-0.5 font-semibold">
                                          Looks like ID — check Title column
                                        </span>
                                      )}
                                      {!row.idLikeWarning && row.duplicateWarning && (
                                        <span className="text-[10px] text-[#f5b915] block mt-0.5">
                                          Possible duplicate
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </td>
                                <td className="py-2 px-2">
                                  <input
                                    type="number"
                                    min={1900}
                                    max={2100}
                                    value={row.year}
                                    onChange={(e) =>
                                      updateRow(row.id, {
                                        year: Math.max(
                                          1900,
                                          Math.min(2100, Number(e.target.value) || row.year)
                                        ),
                                      })
                                    }
                                    className="w-full rounded bg-[#1a2232] border border-white/10 px-2 py-1 text-xs text-[#f8fafc] tabular-nums text-center [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                  />
                                </td>
                                <td className="py-2 px-2">
                                  <select
                                    value={row.quality}
                                    onChange={(e) =>
                                      updateRow(row.id, {
                                        quality: e.target.value as 'HD' | 'HD-CAM' | 'CAM',
                                      })
                                    }
                                    className="w-full rounded bg-[#1a2232] border border-white/10 px-1.5 py-1 text-xs text-[#f8fafc]"
                                  >
                                    <option value="HD">HD</option>
                                    <option value="HD-CAM">HD-CAM</option>
                                    <option value="CAM">CAM</option>
                                  </select>
                                </td>
                                <td className="py-2 px-2">
                                  <input
                                    type="text"
                                    value={row.releasedDate}
                                    placeholder="18 Nov 2026"
                                    onChange={(e) =>
                                      updateRow(row.id, { releasedDate: e.target.value })
                                    }
                                    className="w-full rounded bg-[#1a2232] border border-white/10 px-2 py-1 text-xs text-[#f8fafc]"
                                  />
                                </td>
                                <td className="py-2 px-2">
                                  <input
                                    type="text"
                                    value={row.duration}
                                    placeholder="2h 18m"
                                    onChange={(e) =>
                                      updateRow(row.id, { duration: e.target.value })
                                    }
                                    className="w-full rounded bg-[#1a2232] border border-white/10 px-2 py-1 text-xs text-[#f8fafc]"
                                  />
                                </td>
                                <td className="py-2 px-2">
                                  <input
                                    type="text"
                                    value={row.imdbRating}
                                    placeholder="8.4"
                                    onChange={(e) =>
                                      updateRow(row.id, { imdbRating: e.target.value })
                                    }
                                    className="w-full rounded bg-[#1a2232] border border-white/10 px-2 py-1 text-xs text-[#f8fafc] tabular-nums"
                                  />
                                </td>
                                <td className="py-2 px-2">
                                  <input
                                    type="text"
                                    value={row.cast}
                                    placeholder="Actor 1, Actor 2..."
                                    onChange={(e) => updateRow(row.id, { cast: e.target.value })}
                                    className="w-full rounded bg-[#1a2232] border border-white/10 px-2 py-1 text-xs text-[#f8fafc]"
                                  />
                                </td>
                                <td className="py-2 px-2 whitespace-nowrap">
                                  {row.lookupStatus === 'searching' && (
                                    <span className="inline-flex items-center gap-1 text-[#f5b915] font-semibold">
                                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                      Searching
                                    </span>
                                  )}
                                  {row.lookupStatus === 'found' && (() => {
                                    const missing: string[] = [];
                                    if (!row.releasedDate.trim()) missing.push('Date');
                                    if (!row.duration.trim()) missing.push('Duration');
                                    if (!row.imdbRating.trim()) missing.push('IMDb');
                                    if (!row.cast.trim()) missing.push('Cast');
                                    if (!row.description.trim()) missing.push('Description');
                                    if (missing.length === 0) {
                                      return (
                                        <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                                          <Check className="w-3 h-3" aria-hidden="true" />
                                          Complete
                                        </span>
                                      );
                                    }
                                    return (
                                      <span
                                        className="inline-flex items-center gap-1 text-[#f5b915] font-semibold"
                                        title={`Missing: ${missing.join(', ')}`}
                                      >
                                        <Check className="w-3 h-3" aria-hidden="true" />
                                        {5 - missing.length}/5
                                      </span>
                                    );
                                  })()}
                                  {row.lookupStatus === 'not-found' && (
                                    <span className="text-[#f5b915] font-semibold" title={row.lookupError}>
                                      Check
                                    </span>
                                  )}
                                  {row.lookupStatus === 'error' && (
                                    <span className="text-rose-400 font-semibold" title={row.lookupError}>
                                      Error
                                    </span>
                                  )}
                                  {row.lookupStatus === 'idle' && (
                                    <span className="text-[#64748b]">Ready</span>
                                  )}
                                </td>
                                <td className="py-2 px-2 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      title="Search details for this movie"
                                      disabled={searching || importing}
                                      onClick={() => void runLookupForRows([row])}
                                      className="p-1 rounded bg-[#1b2436] hover:bg-[#233048] text-[#14b8a6] cursor-pointer disabled:opacity-40"
                                    >
                                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      title={isExpanded ? 'Hide extra details' : 'Edit poster, description, director & country'}
                                      onClick={() =>
                                        setExpandedRowId(isExpanded ? null : row.id)
                                      }
                                      className="p-1 rounded bg-[#1b2436] hover:bg-[#233048] text-[#cbd5e1] cursor-pointer"
                                    >
                                      {isExpanded ? (
                                        <ChevronUp className="w-3 h-3" aria-hidden="true" />
                                      ) : (
                                        <ChevronDown className="w-3 h-3" aria-hidden="true" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      title="Remove row"
                                      disabled={importing}
                                      onClick={() => removeRow(row.id)}
                                      className="p-1 rounded bg-[#1b2436] hover:bg-rose-500/20 text-rose-400 cursor-pointer disabled:opacity-40"
                                    >
                                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                                    </button>
                                  </div>
                                </td>
                              </tr>

                              {isExpanded && (
                                <tr className="bg-[#0e131f]/90">
                                  <td colSpan={10} className="p-3 sm:p-4 space-y-3">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                                      <label className="space-y-1">
                                        <span className="text-[10.5px] font-semibold text-[#94a3b8]">
                                          Director
                                        </span>
                                        <input
                                          type="text"
                                          value={row.director}
                                          onChange={(e) =>
                                            updateRow(row.id, { director: e.target.value })
                                          }
                                          className="w-full rounded bg-[#1a2232] border border-white/10 px-2.5 py-1.5 text-xs text-[#f8fafc]"
                                        />
                                      </label>
                                      <label className="space-y-1">
                                        <span className="text-[10.5px] font-semibold text-[#94a3b8]">
                                          Country
                                        </span>
                                        <input
                                          type="text"
                                          value={row.country}
                                          onChange={(e) =>
                                            updateRow(row.id, { country: e.target.value })
                                          }
                                          className="w-full rounded bg-[#1a2232] border border-white/10 px-2.5 py-1.5 text-xs text-[#f8fafc]"
                                        />
                                      </label>
                                      <label className="space-y-1">
                                        <span className="text-[10.5px] font-semibold text-[#94a3b8]">
                                          Language (blank = use default)
                                        </span>
                                        <input
                                          type="text"
                                          value={row.languageLabel}
                                          onChange={(e) =>
                                            updateRow(row.id, { languageLabel: e.target.value })
                                          }
                                          className="w-full rounded bg-[#1a2232] border border-white/10 px-2.5 py-1.5 text-xs text-[#f8fafc]"
                                        />
                                      </label>
                                      <label className="space-y-1">
                                        <span className="text-[10.5px] font-semibold text-[#94a3b8]">
                                          Poster URL
                                        </span>
                                        <input
                                          type="text"
                                          value={row.posterUrl}
                                          placeholder="https://..."
                                          onChange={(e) =>
                                            updateRow(row.id, { posterUrl: e.target.value })
                                          }
                                          className="w-full rounded bg-[#1a2232] border border-white/10 px-2.5 py-1.5 text-xs text-[#f8fafc]"
                                        />
                                      </label>
                                    </div>
                                    <label className="block space-y-1">
                                      <span className="text-[10.5px] font-semibold text-[#94a3b8]">
                                        Description / Synopsis
                                      </span>
                                      <textarea
                                        rows={2}
                                        value={row.description}
                                        onChange={(e) =>
                                          updateRow(row.id, { description: e.target.value })
                                        }
                                        className="w-full rounded bg-[#1a2232] border border-white/10 px-2.5 py-1.5 text-xs text-[#f8fafc]"
                                      />
                                    </label>
                                    {row.genres.length > 0 && (
                                      <p className="text-[11px] text-[#94a3b8]">
                                        Genres: <span className="text-[#14b8a6] font-semibold">{row.genres.join(', ')}</span>
                                      </p>
                                    )}
                                    {row.sources && row.sources.length > 0 && (
                                      <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-[#94a3b8]">
                                        <span>Sources:</span>
                                        {row.sources.slice(0, 3).map((src) => (
                                          <a
                                            key={src.url}
                                            href={src.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-[#14b8a6] hover:underline truncate max-w-[200px]"
                                          >
                                            <span className="truncate">
                                              {src.title || src.url.replace(/^https?:\/\//, '')}
                                            </span>
                                            <ExternalLink className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                          </a>
                                        ))}
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-white/10 bg-[#0e131f]/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-[#94a3b8] tabular-nums">
            {rows.length > 0
              ? `${selectedCount} selected · ${foundCount} auto-filled${idWarningCount > 0 ? ` · ${idWarningCount} ID warning` : ''}`
              : 'Poster images and streaming/download links can be edited after import.'}
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={handleClose}
              className="px-4 py-2 rounded-xl bg-[#1b2436] hover:bg-[#233048] border border-white/10 text-xs font-semibold text-[#cbd5e1] cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            {rows.length > 0 && (
              <button
                type="button"
                disabled={importing || searching || selectedCount === 0}
                onClick={() => void handleImportSelected()}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#14b8a6] hover:brightness-110 text-[#0e131f] text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {importing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Importing...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="tabular-nums">Import {selectedCount} Movie{selectedCount === 1 ? '' : 's'}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
