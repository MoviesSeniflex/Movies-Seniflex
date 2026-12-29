import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  Code2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Link2,
  Megaphone,
  Pencil,
  Play,
  Power,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  deleteAdFromCloud,
  isCloudOwnerConnected,
  syncAdToCloud,
  syncSettingsToCloud,
} from '../../lib/catalogSync';
import { adminApi } from '../../services/adminApi';
import type {
  AdItem,
  AdPlacementKey,
  AdsAnalyticsResponse,
  AdsGlobalConfig,
  AdType,
  SiteSettings,
} from '../../types/admin';
import {
  AD_PLACEMENT_OPTIONS,
  extractAdHostLabel,
  parseAdsGlobalConfig,
  sanitizeAdUrl,
  serializeAdsGlobalConfig,
} from '../../utils/adsLogic';
import { uploadMovieImageFromComputer } from '../../utils/imageUpload';
import { AdOverlayModal } from '../AdOverlayManager';
import { AdminAdsAnalyticsPanel } from './AdminAdsAnalyticsPanel';

interface AdminAdsManagerProps {
  siteSettings: SiteSettings;
  onSettingsUpdated: (next: SiteSettings) => void;
  onCatalogMutated: () => void;
}

const EMPTY_AD_FORM: Omit<AdItem, 'id' | 'createdAt' | 'updatedAt'> = {
  title: '',
  adType: 'link',
  targetUrl: '',
  imageUrl: '',
  htmlCode: '',
  durationSeconds: 5,
  sortOrder: 1,
  isActive: true,
  placements: [],
};

export const AdminAdsManager: React.FC<AdminAdsManagerProps> = ({
  siteSettings,
  onSettingsUpdated,
  onCatalogMutated,
}) => {
  const [ads, setAds] = useState<AdItem[]>([]);
  const [analytics, setAnalytics] = useState<AdsAnalyticsResponse | null>(null);
  const [analyticsDays, setAnalyticsDays] = useState(30);
  const [analyticsHideBots, setAnalyticsHideBots] = useState(true);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<AdsGlobalConfig>(() => parseAdsGlobalConfig(siteSettings));
  const [savingConfig, setSavingConfig] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_AD_FORM);
  const [savingAd, setSavingAd] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [previewAd, setPreviewAd] = useState<AdItem | null>(null);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const flash = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3200);
  };

  const loadAnalytics = async (days = analyticsDays, hideBots = analyticsHideBots) => {
    setLoadingAnalytics(true);
    try {
      const data = await adminApi.getAdsAnalytics(days, hideBots);
      setAnalytics(data);
    } catch {
      // Non-fatal; keep manager interactive
    } finally {
      setLoadingAnalytics(false);
    }
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const [adsRes, setRes] = await Promise.all([adminApi.getAds(), adminApi.getSettings()]);
      setAds(adsRes.ads || []);
      if (setRes.settings) {
        setConfig(parseAdsGlobalConfig(setRes.settings));
      }
      await loadAnalytics(analyticsDays, analyticsHideBots);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load ADS settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    void loadAnalytics(analyticsDays, analyticsHideBots);
  }, [analyticsDays, analyticsHideBots]);

  const persistGlobalConfig = async (nextConfig: AdsGlobalConfig, message: string) => {
    setSavingConfig(true);
    setError(null);
    try {
      const serialized = serializeAdsGlobalConfig(nextConfig);
      const res = await adminApi.updateSettings({ ...siteSettings, ...serialized });
      const updatedSettings = res.settings || { ...siteSettings, ...serialized };
      if (isCloudOwnerConnected()) {
        await syncSettingsToCloud(updatedSettings);
      }
      setConfig(nextConfig);
      onSettingsUpdated(updatedSettings);
      onCatalogMutated();
      flash(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save ADS settings.');
    } finally {
      setSavingConfig(false);
    }
  };

  const toggleGlobalPlacement = (key: AdPlacementKey) => {
    setConfig((prev) => {
      let next: AdPlacementKey[];
      if (key === 'anywhere') {
        next = prev.placements.includes('anywhere') ? ['home'] : ['anywhere'];
      } else {
        const withoutAnywhere = prev.placements.filter((p) => p !== 'anywhere');
        next = withoutAnywhere.includes(key)
          ? withoutAnywhere.filter((p) => p !== key)
          : [...withoutAnywhere, key];
        if (next.length === 0) next = ['anywhere'];
      }
      return { ...prev, placements: next };
    });
  };

  const toggleFormPlacement = (key: AdPlacementKey) => {
    setForm((prev) => {
      const has = prev.placements.includes(key);
      return {
        ...prev,
        placements: has
          ? prev.placements.filter((p) => p !== key)
          : [...prev.placements, key],
      };
    });
  };

  const handleUploadBannerImage = async (file: File) => {
    setUploadingImage(true);
    setError(null);
    try {
      const uploaded = await uploadMovieImageFromComputer(file, 'backdrop');
      setForm((prev) => ({ ...prev, imageUrl: uploaded.url }));
      flash(
        uploaded.cloudSaved
          ? 'Banner image uploaded permanently to Cloud.'
          : 'Banner image uploaded.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload banner image.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSaveAd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!form.title.trim()) {
      setError('Ad title is required.');
      return;
    }
    if (form.adType === 'link' && !sanitizeAdUrl(form.targetUrl)) {
      setError('Please enter a valid https:// or http:// ad link URL.');
      return;
    }
    if (form.adType === 'image' && !sanitizeAdUrl(form.imageUrl)) {
      setError('Please enter an image URL or upload a banner image.');
      return;
    }
    if (form.adType === 'embed' && !form.htmlCode.trim()) {
      setError('Please paste your HTML or ad embed code.');
      return;
    }

    setSavingAd(true);
    try {
      const payload = {
        ...form,
        title: form.title.trim(),
        targetUrl: form.targetUrl.trim(),
        imageUrl: form.imageUrl.trim(),
        durationSeconds: Math.max(0, Math.min(120, Math.round(Number(form.durationSeconds) || 0))),
        sortOrder: Math.max(0, Math.min(10000, Math.round(Number(form.sortOrder) || 1))),
      };

      let targetId = editingId || '';
      if (editingId) {
        await adminApi.updateAd(editingId, payload);
        flash('Ad updated successfully.');
      } else {
        const res = await adminApi.createAd(payload);
        targetId = res.id || '';
        flash('Ad added to rotation.');
      }

      if (isCloudOwnerConnected()) {
        const fresh = await adminApi.getAds();
        const saved =
          fresh.ads.find((a) => a.id === targetId) ||
          fresh.ads.find((a) => a.title === payload.title);
        if (saved) {
          await syncAdToCloud(saved);
        }
      }

      setEditingId(null);
      setForm({ ...EMPTY_AD_FORM, sortOrder: ads.length + 2 });
      await loadAll();
      onCatalogMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save ad.');
    } finally {
      setSavingAd(false);
    }
  };

  const handleToggleAdActive = async (ad: AdItem) => {
    try {
      await adminApi.updateAd(ad.id, { isActive: !ad.isActive });
      if (isCloudOwnerConnected()) {
        await syncAdToCloud({ ...ad, isActive: !ad.isActive });
      }
      await loadAll();
      onCatalogMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle ad status.');
    }
  };

  const handleMoveAd = async (index: number, direction: -1 | 1) => {
    const swapIdx = index + direction;
    if (swapIdx < 0 || swapIdx >= ads.length) return;
    const current = ads[index];
    const target = ads[swapIdx];
    const newCurrentOrder = target.sortOrder === current.sortOrder ? swapIdx + 1 : target.sortOrder;
    const newTargetOrder = target.sortOrder === current.sortOrder ? index + 1 : current.sortOrder;
    try {
      await Promise.all([
        adminApi.updateAd(current.id, { sortOrder: newCurrentOrder }),
        adminApi.updateAd(target.id, { sortOrder: newTargetOrder }),
      ]);
      if (isCloudOwnerConnected()) {
        await Promise.all([
          syncAdToCloud({ ...current, sortOrder: newCurrentOrder }),
          syncAdToCloud({ ...target, sortOrder: newTargetOrder }),
        ]);
      }
      await loadAll();
      onCatalogMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reorder ads.');
    }
  };

  const handleDeleteAd = async (ad: AdItem) => {
    try {
      await adminApi.deleteAd(ad.id);
      if (isCloudOwnerConnected()) {
        await deleteAdFromCloud(ad.id);
      }
      if (editingId === ad.id) {
        setEditingId(null);
        setForm(EMPTY_AD_FORM);
      }
      await loadAll();
      onCatalogMutated();
      flash('Ad deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete ad.');
    }
  };

  const startEdit = (ad: AdItem) => {
    setEditingId(ad.id);
    setForm({
      title: ad.title,
      adType: ad.adType,
      targetUrl: ad.targetUrl,
      imageUrl: ad.imageUrl,
      htmlCode: ad.htmlCode,
      durationSeconds: ad.durationSeconds,
      sortOrder: ad.sortOrder,
      isActive: ad.isActive,
      placements: ad.placements || [],
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const activeAdsCount = ads.filter((a) => a.isActive).length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#f5b915]/15 border border-[#f5b915]/30 flex items-center justify-center text-[#f5b915]">
            <Megaphone className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#f8fafc]">
              ADS Manager
            </h1>
            <p className="text-xs text-[#94a3b8]">
              Open ad links directly in a new tab on click (no popup modal) with custom timing, ON/OFF switch & placement control
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={savingConfig}
          onClick={() =>
            persistGlobalConfig(
              { ...config, enabled: !config.enabled },
              !config.enabled ? 'ADS turned ON across your website.' : 'ADS turned OFF — no ads will show.'
            )
          }
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer disabled:opacity-60 ${
            config.enabled
              ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/30'
              : 'bg-rose-500/15 border-rose-400/35 text-rose-300 hover:bg-rose-500/25'
          }`}
        >
          <Power className="w-4 h-4" aria-hidden="true" />
          <span>{config.enabled ? 'ADS: ON (Active)' : 'ADS: OFF (Stopped)'}</span>
        </button>
      </div>

      {feedback && (
        <div className="rounded-xl bg-[#14b8a6]/10 border border-[#14b8a6]/30 px-4 py-2.5 text-xs font-medium text-[#5eead4]">
          {feedback}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs font-medium text-red-300">
          {error}
        </div>
      )}

      {/* Link Visits Analytics Graph & Flowchart */}
      <AdminAdsAnalyticsPanel
        analytics={analytics}
        loading={loadingAnalytics}
        days={analyticsDays}
        hideBots={analyticsHideBots}
        onDaysChange={(d) => setAnalyticsDays(d)}
        onToggleHideBots={() => setAnalyticsHideBots((prev) => !prev)}
        onRefresh={() => void loadAnalytics(analyticsDays, analyticsHideBots)}
      />

      {/* Global Timing & Placement Controls */}
      <section className="rounded-2xl bg-[#131a29] border border-white/10 p-4 sm:p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#14b8a6]" aria-hidden="true" />
            <h2 className="text-sm font-bold text-[#f8fafc]">
              Timing & Placement Settings
            </h2>
          </div>
          <span className="text-[11px] text-[#94a3b8] tabular-nums">
            {activeAdsCount} active ad{activeAdsCount === 1 ? '' : 's'} in rotation
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <label className="space-y-1.5">
            <span className="block text-xs font-semibold text-[#cbd5e1]">
              Gap Between Ads (seconds)
            </span>
            <input
              type="number"
              min={0}
              max={3600}
              value={config.intervalSeconds}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  intervalSeconds: Math.max(0, Math.min(3600, Number(e.target.value) || 0)),
                }))
              }
              className="w-full rounded-lg bg-[#1a2232] border border-white/10 px-3 py-2 text-sm text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
            />
            <span className="block text-[10.5px] text-[#94a3b8]">
              Time before next click shows the next ad (0 = every click)
            </span>
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs font-semibold text-[#cbd5e1]">
              First Ad Delay (seconds)
            </span>
            <input
              type="number"
              min={0}
              max={600}
              value={config.initialDelaySeconds}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  initialDelaySeconds: Math.max(0, Math.min(600, Number(e.target.value) || 0)),
                }))
              }
              className="w-full rounded-lg bg-[#1a2232] border border-white/10 px-3 py-2 text-sm text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
            />
            <span className="block text-[10.5px] text-[#94a3b8]">
              Wait after site opens before first click triggers an ad
            </span>
          </label>

          <label className="space-y-1.5">
            <span className="block text-xs font-semibold text-[#cbd5e1]">
              Max Ads Per Visitor Session
            </span>
            <input
              type="number"
              min={0}
              max={200}
              value={config.maxPerSession}
              onChange={(e) =>
                setConfig((prev) => ({
                  ...prev,
                  maxPerSession: Math.max(0, Math.min(200, Number(e.target.value) || 0)),
                }))
              }
              className="w-full rounded-lg bg-[#1a2232] border border-white/10 px-3 py-2 text-sm text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
            />
            <span className="block text-[10.5px] text-[#94a3b8]">
              0 = unlimited (cycles #1 → #2 → #3 → repeat)
            </span>
          </label>
        </div>

        <div className="space-y-2.5">
          <p className="text-xs font-semibold text-[#cbd5e1]">
            Where Should Ads Show? (Select Places)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {AD_PLACEMENT_OPTIONS.map((opt) => {
              const checked = config.placements.includes(opt.key);
              return (
                <label
                  key={opt.key}
                  className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                    checked
                      ? 'bg-[#14b8a6]/10 border-[#14b8a6]/40 text-[#f8fafc]'
                      : 'bg-[#1a2232]/70 border-white/5 text-[#cbd5e1] hover:border-white/15'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleGlobalPlacement(opt.key)}
                    className="mt-0.5 accent-[#14b8a6]"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold leading-tight">{opt.label}</span>
                    <span className="block text-[10.5px] text-[#94a3b8] leading-snug mt-0.5">
                      {opt.description}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={savingConfig}
            onClick={() => persistGlobalConfig(config, 'ADS timing & placement settings saved.')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#14b8a6] hover:brightness-110 text-[#0e131f] text-xs font-bold cursor-pointer disabled:opacity-60"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>{savingConfig ? 'Saving...' : 'Save Timing & Places'}</span>
          </button>
        </div>
      </section>

      {/* Add / Edit Ad Form */}
      <section className="rounded-2xl bg-[#131a29] border border-white/10 p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#f8fafc]">
            {editingId ? 'Edit Advertisement' : 'Add New Advertisement'}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setForm({ ...EMPTY_AD_FORM, sortOrder: ads.length + 1 });
              }}
              className="inline-flex items-center gap-1 text-xs text-[#94a3b8] hover:text-[#f8fafc] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Cancel Edit</span>
            </button>
          )}
        </div>

        <form onSubmit={handleSaveAd} className="space-y-4">
          {/* Ad Type Selector */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                { key: 'link', label: 'Direct Link', Icon: Link2 },
                { key: 'image', label: 'Image Banner', Icon: ImageIcon },
                { key: 'embed', label: 'HTML / Ad Code', Icon: Code2 },
              ] as Array<{ key: AdType; label: string; Icon: React.FC<{ className?: string }> }>
            ).map(({ key, label, Icon }) => {
              const active = form.adType === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, adType: key }))}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#f5b915]/15 border-[#f5b915]/45 text-[#f5b915]'
                      : 'bg-[#1a2232] border-white/10 text-[#94a3b8] hover:text-[#f8fafc]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <label className="space-y-1.5 sm:col-span-2">
              <span className="block text-xs font-semibold text-[#cbd5e1]">Ad Title *</span>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                placeholder="e.g. Sponsor Offer #1"
                className="w-full rounded-lg bg-[#1a2232] border border-white/10 px-3 py-2 text-sm text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
              />
            </label>

            <label className="space-y-1.5">
              <span className="block text-xs font-semibold text-[#cbd5e1]">
                Skip Countdown (seconds)
              </span>
              <input
                type="number"
                min={0}
                max={120}
                value={form.durationSeconds}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    durationSeconds: Math.max(0, Math.min(120, Number(e.target.value) || 0)),
                  }))
                }
                className="w-full rounded-lg bg-[#1a2232] border border-white/10 px-3 py-2 text-sm text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
              />
            </label>
          </div>

          {(form.adType === 'link' || form.adType === 'image') && (
            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold text-[#cbd5e1]">
                Destination URL {form.adType === 'link' ? '*' : '(optional click link)'}
              </span>
              <input
                type="url"
                value={form.targetUrl}
                onChange={(e) => setForm((prev) => ({ ...prev, targetUrl: e.target.value }))}
                placeholder="https://example.com/offer"
                className="w-full rounded-lg bg-[#1a2232] border border-white/10 px-3 py-2 text-sm text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
              />
              <span className="block text-[10.5px] text-[#94a3b8]">
                Opens directly in a new tab on click without showing any popup card.
              </span>
            </label>
          )}

          {form.adType === 'image' && (
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-[#cbd5e1]">Banner Image *</span>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  value={form.imageUrl}
                  onChange={(e) => setForm((prev) => ({ ...prev, imageUrl: e.target.value }))}
                  placeholder="https://... or upload from laptop"
                  className="flex-1 min-w-[200px] rounded-lg bg-[#1a2232] border border-white/10 px-3 py-2 text-sm text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
                />
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1f293d] hover:bg-[#2a3752] border border-white/10 text-xs font-semibold text-[#f8fafc] cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5 text-[#14b8a6]" aria-hidden="true" />
                  <span>{uploadingImage ? 'Uploading...' : 'Upload Image'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingImage}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleUploadBannerImage(file);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {sanitizeAdUrl(form.imageUrl) && (
                <img
                  src={sanitizeAdUrl(form.imageUrl)}
                  alt="Ad banner preview"
                  className="max-h-28 rounded-lg border border-white/10 bg-[#0e131f] object-contain"
                />
              )}
            </div>
          )}

          {form.adType === 'embed' && (
            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold text-[#cbd5e1]">
                HTML / Ad Network Code *
              </span>
              <textarea
                rows={4}
                value={form.htmlCode}
                onChange={(e) => setForm((prev) => ({ ...prev, htmlCode: e.target.value }))}
                placeholder="<a href='https://...'><img src='...' /></a> or ad script snippet"
                className="w-full rounded-lg bg-[#1a2232] border border-white/10 px-3 py-2 text-xs font-mono text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
              />
              <span className="block text-[10.5px] text-[#94a3b8]">
                Rendered securely inside a sandboxed frame so it never breaks the website.
              </span>
            </label>
          )}

          {/* Optional Per-Ad Zone Override */}
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-[#cbd5e1]">
              Custom Places for This Ad (Optional — leave unchecked to use global places above)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {AD_PLACEMENT_OPTIONS.map((opt) => {
                const selected = form.placements.includes(opt.key);
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => toggleFormPlacement(opt.key)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[#14b8a6]/20 border-[#14b8a6]/50 text-[#5eead4]'
                        : 'bg-[#1a2232] border-white/10 text-[#94a3b8] hover:text-[#f8fafc]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-center pt-1">
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#cbd5e1]">
                <span>Order #</span>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={form.sortOrder}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      sortOrder: Math.max(0, Math.min(10000, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-20 rounded-lg bg-[#1a2232] border border-white/10 px-2.5 py-1.5 text-sm text-[#f8fafc]"
                />
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#cbd5e1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                  className="accent-[#14b8a6]"
                />
                <span>Active</span>
              </label>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingAd || uploadingImage}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#f5b915] hover:brightness-110 text-[#0e131f] text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                <span>{savingAd ? 'Saving...' : editingId ? 'Update Ad' : 'Add Ad'}</span>
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Saved Ads Rotation Queue */}
      <section className="rounded-2xl bg-[#131a29] border border-white/10 p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#f8fafc]">
            Ads Rotation Queue ({ads.length})
          </h2>
          <span className="text-[11px] text-[#94a3b8]">
            Ads show one by one in this order
          </span>
        </div>

        {loading ? (
          <div className="py-8 flex justify-center">
            <div className="w-6 h-6 rounded-full border-2 border-[#14b8a6] border-t-transparent animate-spin" />
          </div>
        ) : ads.length === 0 ? (
          <div className="rounded-xl bg-[#1a2232]/60 border border-dashed border-white/10 p-8 text-center space-y-1">
            <p className="text-sm font-semibold text-[#cbd5e1]">No ads added yet</p>
            <p className="text-xs text-[#94a3b8]">
              Add one or more ads above, choose where & how often they show, then turn ADS ON.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {ads.map((ad, idx) => (
              <div
                key={ad.id}
                className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  ad.isActive
                    ? 'bg-[#1a2232]/90 border-white/10'
                    : 'bg-[#141923]/60 border-white/5 opacity-65'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-7 h-7 rounded-lg bg-[#0e131f] border border-white/10 text-[#f5b915] text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                    #{idx + 1}
                  </span>

                  {ad.adType === 'image' && sanitizeAdUrl(ad.imageUrl) && (
                    <img
                      src={sanitizeAdUrl(ad.imageUrl)}
                      alt=""
                      className="w-14 h-10 rounded-md object-cover bg-[#0e131f] border border-white/10 shrink-0"
                    />
                  )}

                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#f8fafc] truncate">{ad.title}</p>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-[#94a3b8] mt-0.5">
                      <span className="uppercase font-semibold text-[#14b8a6]">{ad.adType}</span>
                      <span>·</span>
                      <span className="tabular-nums">{ad.durationSeconds}s timer</span>
                      {extractAdHostLabel(ad.targetUrl) && (
                        <>
                          <span>·</span>
                          <span className="truncate max-w-[160px]">{extractAdHostLabel(ad.targetUrl)}</span>
                        </>
                      )}
                      {ad.placements.length > 0 && (
                        <>
                          <span>·</span>
                          <span>{ad.placements.join(', ')}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 justify-end">
                  {(() => {
                    const stat = analytics?.byAd.find((a) => a.adId === ad.id);
                    return (
                      <span
                        title="Total visits recorded for this ad link"
                        className="px-2 py-1 rounded-lg bg-[#14b8a6]/10 border border-[#14b8a6]/25 text-[#5eead4] text-[10.5px] font-bold tabular-nums mr-1"
                      >
                        {stat?.clicks ?? 0} visits
                      </span>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => setPreviewAd(ad)}
                    title="Preview ad"
                    className="p-1.5 rounded-lg bg-[#0e131f] hover:bg-white/10 text-[#f5b915] cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMoveAd(idx, -1)}
                    title="Move up"
                    className="p-1.5 rounded-lg bg-[#0e131f] hover:bg-white/10 text-[#cbd5e1] cursor-pointer disabled:opacity-35"
                  >
                    <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === ads.length - 1}
                    onClick={() => handleMoveAd(idx, 1)}
                    title="Move down"
                    className="p-1.5 rounded-lg bg-[#0e131f] hover:bg-white/10 text-[#cbd5e1] cursor-pointer disabled:opacity-35"
                  >
                    <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleAdActive(ad)}
                    title={ad.isActive ? 'Pause ad' : 'Activate ad'}
                    className={`p-1.5 rounded-lg bg-[#0e131f] hover:bg-white/10 cursor-pointer ${
                      ad.isActive ? 'text-emerald-400' : 'text-[#94a3b8]'
                    }`}
                  >
                    {ad.isActive ? (
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => startEdit(ad)}
                    title="Edit ad"
                    className="p-1.5 rounded-lg bg-[#0e131f] hover:bg-white/10 text-[#cbd5e1] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteAd(ad)}
                    title="Delete ad"
                    className="p-1.5 rounded-lg bg-[#0e131f] hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {previewAd && (
        <AdOverlayModal
          ad={previewAd}
          previewMode
          onClose={() => setPreviewAd(null)}
        />
      )}
    </div>
  );
};
