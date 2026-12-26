import React, { useState } from 'react';
import { ArrowRight, ArrowLeft, FileText, MessageSquare, Smartphone } from 'lucide-react';
import { TRANSLATIONS, type Lang } from '../lib/i18n';
import type { User } from 'firebase/auth';

export interface ConversationSummary {
  id: string;
  title: string;
  activeProvider: string;
  activeModel: string;
  messageCount: number;
  lastPreview?: string;
}

export interface OcrDocSummary {
  id: string;
  title: string;
  detectedLanguage: 'ar' | 'en' | 'mixed';
  pageCount: number;
  tableCount?: number;
}

interface OverviewViewProps {
  lang: Lang;
  user: User | null;
  conversations: ConversationSummary[];
  ocrDocs: OcrDocSummary[];
  onNavigate: (tab: 'chat' | 'ocr' | 'files' | 'providers' | 'android' | 'settings') => void;
  onOpenConversation: (id: string) => void;
  onOpenOcrDoc: (id: string) => void;
  onSignIn: () => void;
}

const HERO_IMAGE = '/src/assets/images/bayan_hero_workspace_1798323197187.jpg';

export const OverviewView: React.FC<OverviewViewProps> = ({
  lang,
  user,
  conversations,
  ocrDocs,
  onNavigate,
  onOpenConversation,
  onOpenOcrDoc,
  onSignIn,
}) => {
  const t = TRANSLATIONS[lang];
  const [heroError, setHeroError] = useState(false);
  const ArrowIcon = lang === 'ar' ? ArrowLeft : ArrowRight;

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-12">
      {/* Hero Split — equal height balance */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-between py-2 space-y-6">
          <div className="space-y-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t.heroMeta}
            </p>
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 leading-tight [text-wrap:balance]">
              {t.heroTitle}
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
              {t.heroSubtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('chat')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{t.heroPrimaryCta}</span>
                  <ArrowIcon className="w-4 h-4 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('ocr')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{t.heroSecondaryCta}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
              >
                <span>{t.signIn}</span>
                <ArrowIcon className="w-4 h-4 shrink-0" />
              </button>
            )}
          </div>
        </div>

        <div className="lg:col-span-6 min-h-[260px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
          {!heroError ? (
            <img
              src={HERO_IMAGE}
              alt={t.brand}
              referrerPolicy="no-referrer"
              onError={() => setHeroError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-900 dark:to-slate-800">
              <FileText className="w-10 h-10 text-slate-400 mb-3" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{t.brand}</p>
            </div>
          )}
        </div>
      </section>

      {/* Core Modules — hairline separation, single-level depth */}
      <section className="space-y-6 border-t border-slate-200 dark:border-slate-800 pt-10">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          {t.quickStartTitle}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <button
            type="button"
            onClick={() => onNavigate('chat')}
            className="text-start p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-700/50 dark:hover:border-blue-500/50 transition-colors flex flex-col justify-between gap-4"
          >
            <div className="space-y-2.5">
              <MessageSquare className="w-5 h-5 text-blue-700 dark:text-blue-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.modOneTitle}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {t.modOneDesc}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400">
              <span>{t.heroPrimaryCta}</span>
              <ArrowIcon className="w-3.5 h-3.5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('ocr')}
            className="text-start p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-700/50 dark:hover:border-blue-500/50 transition-colors flex flex-col justify-between gap-4"
          >
            <div className="space-y-2.5">
              <FileText className="w-5 h-5 text-blue-700 dark:text-blue-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.modTwoTitle}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {t.modTwoDesc}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400">
              <span>{t.heroSecondaryCta}</span>
              <ArrowIcon className="w-3.5 h-3.5" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('android')}
            className="text-start p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-700/50 dark:hover:border-blue-500/50 transition-colors flex flex-col justify-between gap-4"
          >
            <div className="space-y-2.5">
              <Smartphone className="w-5 h-5 text-blue-700 dark:text-blue-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.modThreeTitle}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {t.modThreeDesc}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400">
              <span>{t.navAndroid}</span>
              <ArrowIcon className="w-3.5 h-3.5" />
            </span>
          </button>
        </div>
      </section>

      {/* Recent Cloud-Synced Activity */}
      {user && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-8 border-t border-slate-200 dark:border-slate-800 pt-10">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.recentConversations}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('chat')}
                className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                {t.newChat}
              </button>
            </div>
            {conversations.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-6 border-y border-slate-200 dark:border-slate-800">
                {t.emptyConversations}
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
                {conversations.slice(0, 5).map((conv) => (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => onOpenConversation(conv.id)}
                    className="w-full py-3.5 flex items-center justify-between gap-4 text-start hover:bg-slate-100/70 dark:hover:bg-slate-900/70 px-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {conv.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        {conv.activeProvider} · {conv.activeModel} · {conv.messageCount} msgs
                      </p>
                    </div>
                    <ArrowIcon className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.recentDocuments}
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('ocr')}
                className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                {t.heroSecondaryCta}
              </button>
            </div>
            {ocrDocs.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-6 border-y border-slate-200 dark:border-slate-800">
                {t.emptyOcrDocs}
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
                {ocrDocs.slice(0, 5).map((docItem) => (
                  <button
                    key={docItem.id}
                    type="button"
                    onClick={() => onOpenOcrDoc(docItem.id)}
                    className="w-full py-3.5 flex items-center justify-between gap-4 text-start hover:bg-slate-100/70 dark:hover:bg-slate-900/70 px-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {docItem.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        {docItem.detectedLanguage.toUpperCase()} · {docItem.pageCount} {t.pages} · {docItem.tableCount || 0} {t.tables}
                      </p>
                    </div>
                    <ArrowIcon className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
