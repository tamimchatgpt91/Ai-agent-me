import React, { useState } from 'react';
import { CheckCircle2, Loader2, Shield, Trash2, XCircle } from 'lucide-react';
import { apiFetch, type ProviderId, type ProviderSummary } from '../lib/api';
import { TRANSLATIONS, type Lang } from '../lib/i18n';

interface ProvidersViewProps {
  lang: Lang;
  providers: ProviderSummary[];
  onRefresh: () => Promise<void>;
}

export const ProvidersView: React.FC<ProvidersViewProps> = ({ lang, providers, onRefresh }) => {
  const t = TRANSLATIONS[lang];
  const [drafts, setDrafts] = useState<
    Record<string, { apiKey: string; baseUrl: string; selectedModel: string }>
  >({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; message: string; latencyMs: number }>
  >({});

  const getDraft = (p: ProviderSummary) =>
    drafts[p.id] || {
      apiKey: '',
      baseUrl: p.baseUrl || p.defaultBaseUrl || '',
      selectedModel: p.selectedModel || p.defaultModel,
    };

  const patchDraft = (p: ProviderSummary, patch: Partial<{ apiKey: string; baseUrl: string; selectedModel: string }>) => {
    setDrafts((prev) => ({
      ...prev,
      [p.id]: { ...getDraft(p), ...patch },
    }));
  };

  const handleSave = async (p: ProviderSummary) => {
    const d = getDraft(p);
    setSavingId(p.id);
    try {
      await apiFetch(`/api/providers/${p.id}/config`, {
        method: 'PUT',
        body: JSON.stringify({
          apiKey: d.apiKey || undefined,
          baseUrl: d.baseUrl || undefined,
          selectedModel: d.selectedModel,
          enabled: true,
        }),
      });
      patchDraft(p, { apiKey: '' });
      await onRefresh();
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [p.id]: {
          ok: false,
          message: err instanceof Error ? err.message : 'Save failed',
          latencyMs: 0,
        },
      }));
    } finally {
      setSavingId(null);
    }
  };

  const handleRemove = async (id: ProviderId) => {
    setSavingId(id);
    try {
      await apiFetch(`/api/providers/${id}/config`, { method: 'DELETE' });
      await onRefresh();
      setTestResults((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleTest = async (p: ProviderSummary) => {
    const d = getDraft(p);
    setTestingId(p.id);
    try {
      const res = await apiFetch<{ ok: boolean; message: string; latencyMs: number }>(
        `/api/providers/${p.id}/test`,
        {
          method: 'POST',
          body: JSON.stringify({
            model: d.selectedModel,
            baseUrl: d.baseUrl || undefined,
            apiKey: d.apiKey || undefined,
          }),
        }
      );
      setTestResults((prev) => ({ ...prev, [p.id]: res }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [p.id]: { ok: false, message: err instanceof Error ? err.message : 'Test failed', latencyMs: 0 },
      }));
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-8 space-y-8">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
          {t.navProviders}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 flex items-center gap-2">
          <Shield className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
          <span>
            {lang === 'ar'
              ? 'جميع مفاتيح API تُشفر بتقنية AES-256-GCM وتُحفظ على الخادم فقط ولا تُرسل إلى المتصفح أبدًا.'
              : 'All third-party API keys are encrypted with AES-256-GCM server-side and never exposed to the browser.'}
          </span>
        </p>
      </div>

      <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
        {providers.map((p) => {
          const d = getDraft(p);
          const result = testResults[p.id];
          const caps = Object.entries(p.capabilities)
            .filter(([, enabled]) => enabled)
            .map(([key]) => key)
            .join(' · ');

          return (
            <section key={p.id} className="py-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-3">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {p.name}
                    </h2>
                    <span
                      className={`text-xs font-medium ${
                        p.configured
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {p.configured ? t.connected : t.unconfigured}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t.capabilities}: {caps}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={testingId === p.id}
                    onClick={() => void handleTest(p)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    {testingId === p.id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{t.testConnection}</span>
                  </button>
                  {!p.managedByServer && p.keySource === 'user_encrypted' && (
                    <button
                      type="button"
                      disabled={savingId === p.id}
                      onClick={() => void handleRemove(p.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t.removeKey}</span>
                    </button>
                  )}
                </div>
              </div>

              {p.managedByServer ? (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {t.providerManaged}
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      {t.providerAddKey} {p.keyHint ? `(${p.keyHint})` : ''}
                    </label>
                    <input
                      type="password"
                      value={d.apiKey}
                      onChange={(e) => patchDraft(p, { apiKey: e.target.value })}
                      placeholder={p.configured ? '••••••••••••' : 'sk-...'}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      {t.baseUrl}
                    </label>
                    <input
                      type="url"
                      value={d.baseUrl}
                      onChange={(e) => patchDraft(p, { baseUrl: e.target.value })}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      {t.model}
                    </label>
                    <div className="flex items-center gap-2">
                      <select
                        value={d.selectedModel}
                        onChange={(e) => patchDraft(p, { selectedModel: e.target.value })}
                        className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      >
                        {p.models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={savingId === p.id}
                        onClick={() => void handleSave(p)}
                        className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800 whitespace-nowrap"
                      >
                        {t.save}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {result && (
                <div
                  className={`inline-flex items-center gap-2 text-xs ${
                    result.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {result.ok ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                  <span>
                    {result.message} {result.latencyMs ? `(${result.latencyMs} ms)` : ''}
                  </span>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
};
