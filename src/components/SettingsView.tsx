import React, { useState } from 'react';
import { Loader2, Moon, Sun, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { apiFetch } from '../lib/api';
import { TRANSLATIONS, type Lang } from '../lib/i18n';

export const SettingsView: React.FC<{ lang: Lang }> = ({ lang }) => {
  const t = TRANSLATIONS[lang];
  const { user, prefs, updatePreferences, signOutUser } = useAuth();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handlePurgeData = async () => {
    setDeleting(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ ok: boolean; filesRemoved: number }>('/api/account/data', {
        method: 'DELETE',
      });
      setNotice(
        lang === 'ar'
          ? `تم حذف ${res.filesRemoved} ملفًا ومفاتيح API المحفوظة بنجاح.`
          : `Removed ${res.filesRemoved} stored server file(s) and encrypted API keys.`
      );
      setConfirmingDelete(false);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Deletion failed.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-6 py-8 space-y-8">
      <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
        {t.navSettings}
      </h1>

      <section className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
        <div className="py-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">{t.language}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              English (LTR) / العربية (RTL)
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => void updatePreferences({ language: 'en' })}
              className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                prefs.language === 'en'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => void updatePreferences({ language: 'ar' })}
              className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                prefs.language === 'ar'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              العربية
            </button>
          </div>
        </div>

        <div className="py-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {lang === 'ar' ? 'المظهر' : 'Appearance'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {prefs.theme === 'dark' ? t.darkMode : t.lightMode}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void updatePreferences({ theme: prefs.theme === 'dark' ? 'light' : 'dark' })}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {prefs.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{prefs.theme === 'dark' ? t.lightMode : t.darkMode}</span>
          </button>
        </div>

        <div className="py-5 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {lang === 'ar' ? 'مدة الاحتفاظ بالملفات (أيام)' : 'File retention policy (days)'}
            </p>
          </div>
          <select
            value={prefs.retentionDays}
            onChange={(e) => void updatePreferences({ retentionDays: Number(e.target.value) })}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 tabular-nums"
          >
            <option value={30}>30</option>
            <option value={90}>90</option>
            <option value={180}>180</option>
            <option value={365}>365</option>
          </select>
        </div>

        {user && (
          <div className="py-5 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                {user.displayName || 'Account'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{user.email}</p>
            </div>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {t.signOut}
            </button>
          </div>
        )}
      </section>

      {notice && (
        <p className="text-xs text-slate-700 dark:text-slate-300">{notice}</p>
      )}

      {user && (
        <section className="p-5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/50 dark:bg-red-950/20 space-y-3">
          <h2 className="text-sm font-semibold text-red-800 dark:text-red-300">
            {t.deleteConfirmTitle}
          </h2>
          <p className="text-xs text-red-700/80 dark:text-red-300/80 leading-relaxed">
            {t.deleteConfirmDesc}
          </p>
          {!confirmingDelete ? (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t.deleteAllData}</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handlePurgeData()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-red-700 text-white hover:bg-red-800 disabled:opacity-50"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{t.delete}</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              >
                {t.cancel}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
