import React, { useState } from 'react';
import { Download, Laptop, Loader2, ShieldCheck, Smartphone } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { downloadAuthenticatedFile } from '../lib/api';
import { TRANSLATIONS, type Lang } from '../lib/i18n';
import { PWAInstallButton } from './PWAInstallButton';

export const AndroidSyncView: React.FC<{ lang: Lang }> = ({ lang }) => {
  const t = TRANSLATIONS[lang];
  const { prefs, updatePreferences } = useAuth();
  const [downloading, setDownloading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [newLabel, setNewLabel] = useState('');

  const handleDownloadAndroidZip = async () => {
    setErrorMsg(null);
    setDownloading(true);
    try {
      await downloadAuthenticatedFile(
        '/api/deliverables/android-source',
        'bayan-studio-android-and-docs.zip'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloading(false);
    }
  };

  const handleRegisterAndroidSlot = async () => {
    const label = newLabel.trim();
    if (!label) return;
    const nextDevices = [
      ...prefs.devices,
      {
        id: `android_${Date.now()}`,
        label: label.slice(0, 48),
        platform: 'android' as const,
        lastSeenAt: new Date().toISOString(),
      },
    ].slice(0, 5);
    await updatePreferences({ devices: nextDevices });
    setNewLabel('');
  };

  const handleRemoveDevice = async (id: string) => {
    await updatePreferences({
      devices: prefs.devices.filter((d) => d.id !== id),
    });
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-10">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
          {t.androidTitle}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-3xl">
          {t.androidDesc}
        </p>
      </div>

      {/* Download Actions */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={downloading}
          onClick={() => void handleDownloadAndroidZip()}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800 transition-colors disabled:opacity-50 whitespace-nowrap"
        >
          {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          <span>{t.downloadAndroidZip}</span>
        </button>
        <PWAInstallButton lang={lang} />
      </div>

      {errorMsg && (
        <p className="text-xs text-red-600 dark:text-red-400">{errorMsg}</p>
      )}

      {/* Linked Devices */}
      <section className="space-y-4 border-t border-slate-200 dark:border-slate-800 pt-8">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          {t.devicesTitle}
        </h2>
        <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
          {prefs.devices.map((d) => (
            <div key={d.id} className="py-3.5 flex items-center justify-between gap-4 text-sm">
              <div className="flex items-center gap-3">
                {d.platform === 'android' ? (
                  <Smartphone className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                ) : (
                  <Laptop className="w-4 h-4 text-slate-500" />
                )}
                <div>
                  <p className="font-medium text-slate-900 dark:text-slate-100">{d.label}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {d.platform.toUpperCase()} · {new Date(d.lastSeenAt).toLocaleDateString()}
                  </p>
                </div>
              </div>
              {d.platform === 'android' && (
                <button
                  type="button"
                  onClick={() => void handleRemoveDevice(d.id)}
                  className="text-xs text-red-600 hover:underline"
                >
                  {t.delete}
                </button>
              )}
            </div>
          ))}
        </div>

        {prefs.devices.filter((d) => d.platform === 'android').length < 2 && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder={lang === 'ar' ? 'اسم جهاز أندرويد (مثال: Pixel 9)' : 'Android device label (e.g. Pixel 9)'}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 w-64"
            />
            <button
              type="button"
              onClick={() => void handleRegisterAndroidSlot()}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {lang === 'ar' ? 'تسجيل جهاز أندرويد' : 'Register Android Slot'}
            </button>
          </div>
        )}
      </section>

      {/* Google Play Readiness & Compliance Disclaimer */}
      <section className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
        <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100 font-semibold text-sm">
          <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" />
          <span>
            {lang === 'ar'
              ? 'جاهزية Google Play وتوثيق الحزمة'
              : 'Google Play Readiness & Build Deliverables'}
          </span>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          {t.complianceNotice}
        </p>
        <ul className="text-xs text-slate-700 dark:text-slate-300 space-y-1.5 list-disc ps-5">
          <li>Kotlin + Jetpack Compose project (`minSdk = 31` Android 12, `targetSdk = 35`)</li>
          <li>Universal signed release APK Gradle configuration (`universalApk = true`) + signing template</li>
          <li>Native Android file picker, share intent receiver, WorkManager background sync, and Arabic/English TTS</li>
          <li>Data Safety disclosure, Privacy Policy outline, PostgreSQL migration schema, and Deployment Guide</li>
        </ul>
      </section>
    </div>
  );
};
