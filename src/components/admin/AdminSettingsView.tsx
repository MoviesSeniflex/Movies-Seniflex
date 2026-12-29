import React, { useEffect, useState } from 'react';
import { Check, Save, ShieldAlert } from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import { isCloudOwnerConnected, syncSettingsToCloud } from '../../lib/catalogSync';
import { SiteSettings } from '../../types/admin';
import { sanitizeSafeImageSrc } from '../../utils/adminLogic';

interface AdminSettingsViewProps {
  canManageSettings: boolean;
  onSettingsSaved: (nextSettings: SiteSettings) => void;
}

export const AdminSettingsView: React.FC<AdminSettingsViewProps> = ({
  canManageSettings,
  onSettingsSaved,
}) => {
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminApi
      .getSettings()
      .then((res) => setSettings(res.settings))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load settings.'))
      .finally(() => setLoading(false));
  }, []);

  const updateField = (key: keyof SiteSettings, val: string) => {
    setSettings((prev) => (prev ? { ...prev, [key]: val } : prev));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings || !canManageSettings) return;
    setSaving(true);
    setError(null);
    setSavedNotice(false);
    try {
      const res = await adminApi.updateSettings(settings);
      if (isCloudOwnerConnected()) {
        await syncSettingsToCloud(res.settings);
      }
      setSettings(res.settings);
      onSettingsSaved(res.settings);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !settings) {
    return <div className="h-72 rounded-xl bg-[#131a29] border border-white/10 animate-pulse" />;
  }

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#f8fafc]">Platform Settings</h2>
          <p className="text-xs text-[#94a3b8]">
            Configure branding, theme tokens, social channels, SEO metadata, and storefront maintenance mode.
          </p>
        </div>

        {canManageSettings && (
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#14b8a6] hover:brightness-110 text-xs font-bold text-[#0e131f] cursor-pointer disabled:opacity-50"
          >
            {savedNotice ? <Check className="w-4 h-4" aria-hidden="true" /> : <Save className="w-4 h-4" aria-hidden="true" />}
            <span>{saving ? 'Saving...' : savedNotice ? 'Settings Saved' : 'Save Settings'}</span>
          </button>
        )}
      </div>

      {!canManageSettings && (
        <div className="rounded-lg bg-[#131a29] border border-white/10 px-4 py-3 flex items-center gap-2.5 text-xs text-[#94a3b8]">
          <ShieldAlert className="w-4 h-4 text-[#f5b915] shrink-0" aria-hidden="true" />
          <span>Settings are read-only for your role. Contact a Super Admin to modify configuration.</span>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Website Identity */}
      <section className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
        <h3 className="font-display text-sm font-bold text-[#f8fafc]">Website Branding</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="set-site-name" className="block text-xs font-semibold text-[#cbd5e1]">
              Website Name
            </label>
            <input
              id="set-site-name"
              type="text"
              value={settings.site_name}
              onChange={(e) => updateField('site_name', e.target.value)}
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="set-site-tagline" className="block text-xs font-semibold text-[#cbd5e1]">
              Tagline
            </label>
            <input
              id="set-site-tagline"
              type="text"
              value={settings.site_tagline}
              onChange={(e) => updateField('site_tagline', e.target.value)}
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="set-site-logo" className="block text-xs font-semibold text-[#cbd5e1]">
              Website Logo URL
            </label>
            <div className="flex items-center gap-2.5">
              <img
                src={sanitizeSafeImageSrc(settings.site_logo, '/assets/logo-sm.jpg')}
                alt="Site logo preview"
                className="w-9 h-9 rounded-full object-cover bg-black border border-white/10 shrink-0"
              />
              <input
                id="set-site-logo"
                type="text"
                value={settings.site_logo}
                onChange={(e) => updateField('site_logo', e.target.value)}
                className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="set-site-favicon" className="block text-xs font-semibold text-[#cbd5e1]">
              Favicon URL
            </label>
            <input
              id="set-site-favicon"
              type="text"
              value={settings.site_favicon}
              onChange={(e) => updateField('site_favicon', e.target.value)}
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="set-site-desc" className="block text-xs font-semibold text-[#cbd5e1]">
            Website Description
          </label>
          <textarea
            id="set-site-desc"
            rows={2}
            value={settings.site_description}
            onChange={(e) => updateField('site_description', e.target.value)}
            className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc] focus:outline-none focus:border-[#14b8a6]"
          />
        </div>
      </section>

      {/* Theme & Homepage Content */}
      <section className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
        <h3 className="font-display text-sm font-bold text-[#f8fafc]">
          Theme & Homepage Content
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="set-theme-accent" className="block text-xs font-semibold text-[#cbd5e1]">
              Primary Teal Accent
            </label>
            <input
              id="set-theme-accent"
              type="text"
              value={settings.theme_accent}
              onChange={(e) => updateField('theme_accent', e.target.value)}
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs font-mono text-[#f8fafc]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="set-theme-secondary" className="block text-xs font-semibold text-[#cbd5e1]">
              Gold Highlight Color
            </label>
            <input
              id="set-theme-secondary"
              type="text"
              value={settings.theme_secondary}
              onChange={(e) => updateField('theme_secondary', e.target.value)}
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs font-mono text-[#f8fafc]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="set-hero-title" className="block text-xs font-semibold text-[#cbd5e1]">
              Homepage Shelf Heading
            </label>
            <input
              id="set-hero-title"
              type="text"
              value={settings.homepage_hero_title}
              onChange={(e) => updateField('homepage_hero_title', e.target.value)}
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
            />
          </div>

          <div className="flex items-end">
            <label className="w-full flex items-center justify-between rounded-lg bg-[#0e131f] border border-white/10 px-3.5 py-2 text-xs text-[#cbd5e1] cursor-pointer">
              <span>Show Featured Releases Row</span>
              <input
                type="checkbox"
                checked={settings.homepage_featured_enabled === 'true'}
                onChange={(e) =>
                  updateField('homepage_featured_enabled', e.target.checked ? 'true' : 'false')
                }
                className="accent-[#14b8a6]"
              />
            </label>
          </div>
        </div>
      </section>

      {/* Social Media Links */}
      <section className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
        <h3 className="font-display text-sm font-bold text-[#f8fafc]">Social Media Links</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="set-yt" className="block text-xs font-semibold text-[#cbd5e1]">
              YouTube Subscribe URL
            </label>
            <input
              id="set-yt"
              type="url"
              value={settings.social_youtube}
              onChange={(e) => updateField('social_youtube', e.target.value)}
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="set-gh" className="block text-xs font-semibold text-[#cbd5e1]">
              GitHub URL
            </label>
            <input
              id="set-gh"
              type="url"
              value={settings.social_github}
              onChange={(e) => updateField('social_github', e.target.value)}
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="set-ig" className="block text-xs font-semibold text-[#cbd5e1]">
              Instagram URL
            </label>
            <input
              id="set-ig"
              type="url"
              value={settings.social_instagram}
              onChange={(e) => updateField('social_instagram', e.target.value)}
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="set-fb" className="block text-xs font-semibold text-[#cbd5e1]">
              Facebook URL
            </label>
            <input
              id="set-fb"
              type="url"
              value={settings.social_facebook}
              onChange={(e) => updateField('social_facebook', e.target.value)}
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="set-tg" className="block text-xs font-semibold text-[#cbd5e1]">
              Telegram URL
            </label>
            <input
              id="set-tg"
              type="url"
              value={settings.social_telegram}
              onChange={(e) => updateField('social_telegram', e.target.value)}
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="set-li" className="block text-xs font-semibold text-[#cbd5e1]">
              LinkedIn URL
            </label>
            <input
              id="set-li"
              type="url"
              value={settings.social_linkedin}
              onChange={(e) => updateField('social_linkedin', e.target.value)}
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor="set-email" className="block text-xs font-semibold text-[#cbd5e1]">
              Contact Email
            </label>
            <input
              id="set-email"
              type="email"
              value={settings.social_email}
              onChange={(e) => updateField('social_email', e.target.value)}
              className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
            />
          </div>
        </div>
      </section>

      {/* SEO & Maintenance Mode */}
      <section className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
        <h3 className="font-display text-sm font-bold text-[#f8fafc]">
          SEO Settings & Maintenance Mode
        </h3>
        <div className="space-y-1.5">
          <label htmlFor="set-seo-keywords" className="block text-xs font-semibold text-[#cbd5e1]">
            SEO Keywords
          </label>
          <input
            id="set-seo-keywords"
            type="text"
            value={settings.seo_keywords}
            onChange={(e) => updateField('seo_keywords', e.target.value)}
            className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
          />
        </div>

        <label className="flex items-center justify-between rounded-lg bg-[#0e131f] border border-white/10 px-4 py-3 text-xs font-semibold text-[#f8fafc] cursor-pointer">
          <div>
            <p>Maintenance Mode</p>
            <p className="text-[11px] font-normal text-[#94a3b8]">
              Temporarily display maintenance notice to public storefront visitors while Admins retain console access.
            </p>
          </div>
          <input
            type="checkbox"
            checked={settings.maintenance_mode === 'true'}
            onChange={(e) =>
              updateField('maintenance_mode', e.target.checked ? 'true' : 'false')
            }
            className="accent-[#f5b915] w-4 h-4 shrink-0"
          />
        </label>

        <div className="space-y-1.5">
          <label htmlFor="set-maint-msg" className="block text-xs font-semibold text-[#cbd5e1]">
            Maintenance Message
          </label>
          <input
            id="set-maint-msg"
            type="text"
            value={settings.maintenance_message}
            onChange={(e) => updateField('maintenance_message', e.target.value)}
            className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
          />
        </div>
      </section>

      {/* First-Visit Important Notice Popup */}
      <section className="rounded-xl bg-[#131a29] border border-white/10 p-5 space-y-4">
        <h3 className="font-display text-sm font-bold text-[#f8fafc]">
          First-Visit Important Notice Popup
        </h3>

        <label className="flex items-center justify-between rounded-lg bg-[#0e131f] border border-white/10 px-4 py-3 text-xs font-semibold text-[#f8fafc] cursor-pointer">
          <div>
            <p>Show Important Notice on First Visit</p>
            <p className="text-[11px] font-normal text-[#94a3b8]">
              Displays the social media Groups &amp; Channels welcome popup to storefront visitors. Links pull from Telegram, Instagram, and YouTube above.
            </p>
          </div>
          <input
            type="checkbox"
            checked={settings.welcome_notice_enabled !== 'false'}
            onChange={(e) =>
              updateField('welcome_notice_enabled', e.target.checked ? 'true' : 'false')
            }
            className="accent-[#14b8a6] w-4 h-4 shrink-0"
          />
        </label>

        <div className="space-y-1.5">
          <label htmlFor="set-notice-title" className="block text-xs font-semibold text-[#cbd5e1]">
            Notice Heading
          </label>
          <input
            id="set-notice-title"
            type="text"
            value={settings.welcome_notice_title ?? 'Important Notice'}
            onChange={(e) => updateField('welcome_notice_title', e.target.value)}
            className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="set-notice-msg" className="block text-xs font-semibold text-[#cbd5e1]">
            Notice Message
          </label>
          <textarea
            id="set-notice-msg"
            rows={2}
            value={
              settings.welcome_notice_message ??
              "Don't miss out! Stay connected with us on social media to ensure you never lose access to Movies Seniflex updates and exclusive content."
            }
            onChange={(e) => updateField('welcome_notice_message', e.target.value)}
            className="w-full rounded-lg bg-[#0e131f] border border-white/10 px-3 py-2 text-xs text-[#f8fafc]"
          />
        </div>
      </section>
    </form>
  );
};
