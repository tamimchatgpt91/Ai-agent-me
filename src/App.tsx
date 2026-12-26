import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { Menu, X } from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OverviewView, type ConversationSummary, type OcrDocSummary } from './components/OverviewView';
import { ChatView } from './components/ChatView';
import { OcrView } from './components/OcrView';
import { FilesView } from './components/FilesView';
import { ProvidersView } from './components/ProvidersView';
import { AndroidSyncView } from './components/AndroidSyncView';
import { SettingsView } from './components/SettingsView';
import { OfflineBanner } from './components/PWAInstallButton';
import { db } from './lib/firebase';
import { apiFetch, type ProviderSummary } from './lib/api';
import { TRANSLATIONS } from './lib/i18n';

type ActiveTab = 'overview' | 'chat' | 'ocr' | 'files' | 'providers' | 'android' | 'settings';

const Shell: React.FC = () => {
  const { user, authReady, prefs, signInWithGoogle, updatePreferences, authError } = useAuth();
  const lang = prefs.language;
  const t = TRANSLATIONS[lang];

  const [tab, setTab] = useState<ActiveTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [activeOcrId, setActiveOcrId] = useState<string | null>(null);
  const [providers, setProviders] = useState<ProviderSummary[]>([]);
  const [recentConvs, setRecentConvs] = useState<ConversationSummary[]>([]);
  const [recentOcrDocs, setRecentOcrDocs] = useState<OcrDocSummary[]>([]);

  const loadProviders = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch<{ providers: ProviderSummary[] }>('/api/providers');
      setProviders(res.providers);
    } catch (err) {
      console.warn('Could not fetch AI providers:', err);
    }
  }, [user]);

  useEffect(() => {
    if (authReady && user) {
      void loadProviders();
    }
  }, [authReady, user, loadProviders]);

  useEffect(() => {
    if (!authReady || !user) {
      setRecentConvs([]);
      setRecentOcrDocs([]);
      return;
    }

    const unsubConvs = onSnapshot(
      query(
        collection(db, 'conversations'),
        where('ownerId', '==', user.uid),
        orderBy('updatedAt', 'desc'),
        limit(5)
      ),
      (snap) => {
        setRecentConvs(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              title: String(data.title || 'Untitled'),
              activeProvider: String(data.activeProvider || 'gemini'),
              activeModel: String(data.activeModel || 'gemini-helium'),
              messageCount: Number(data.messageCount || 0),
            };
          })
        );
      },
      (err) => console.warn('Conversations listener error:', err)
    );

    const unsubOcr = onSnapshot(
      query(
        collection(db, 'ocrDocuments'),
        where('ownerId', '==', user.uid),
        orderBy('updatedAt', 'desc'),
        limit(5)
      ),
      (snap) => {
        setRecentOcrDocs(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              title: String(data.title || 'Untitled'),
              detectedLanguage:
                data.detectedLanguage === 'ar' || data.detectedLanguage === 'mixed'
                  ? data.detectedLanguage
                  : 'en',
              pageCount: Number(data.pageCount || 1),
              tableCount: Number(data.tableCount || 0),
            };
          })
        );
      },
      (err) => console.warn('OCR docs listener error:', err)
    );

    return () => {
      unsubConvs();
      unsubOcr();
    };
  }, [authReady, user]);

  const navLinks: Array<{ id: ActiveTab; label: string }> = [
    { id: 'chat', label: t.navChat },
    { id: 'ocr', label: t.navOcr },
    { id: 'files', label: t.navFiles },
    { id: 'providers', label: t.navProviders },
    { id: 'android', label: t.navAndroid },
  ];

  const handleNavClick = (next: ActiveTab) => {
    setTab(next);
    setMobileMenuOpen(false);
  };

  const requiresAuth = tab !== 'overview' && tab !== 'settings' && !user;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Strict 3-Zone Single-Row Top Header */}
      <header className="h-16 sticky top-0 z-40 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => handleNavClick('overview')}
          className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
        >
          {t.brand}
        </button>

        {/* Zone 2: 5 concise single-line nav links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
          {navLinks.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors border-b-2 ${
                tab === item.id
                  ? 'text-slate-900 dark:text-slate-100 border-blue-700 dark:border-blue-400'
                  : 'border-transparent hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 primary action (or mobile menu toggle) */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => handleNavClick('settings')}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            >
              {t.navSettings}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
            >
              {t.signIn}
            </button>
          )}
          <button
            type="button"
            aria-label="Toggle Menu"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="md:hidden p-2 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-4 space-y-2">
          {navLinks.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`block w-full text-start py-2 text-sm font-medium ${
                tab === item.id ? 'text-blue-700 dark:text-blue-400' : 'text-slate-700 dark:text-slate-300'
              }`}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              void updatePreferences({ language: lang === 'en' ? 'ar' : 'en' });
              setMobileMenuOpen(false);
            }}
            className="block w-full text-start py-2 text-sm text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800 pt-3"
          >
            {lang === 'en' ? 'التبديل إلى العربية' : 'Switch to English'}
          </button>
        </div>
      )}

      {authError && (
        <div className="bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900 px-6 py-2 text-xs text-red-700 dark:text-red-300">
          {authError}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1">
        {!authReady ? (
          <div className="p-16 text-center text-sm text-slate-500">
            {lang === 'ar' ? 'جارٍ تحميل مساحة العمل...' : 'Loading workspace...'}
          </div>
        ) : requiresAuth ? (
          <div className="max-w-lg mx-auto px-6 py-24 text-center space-y-5">
            <h1 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
              {t.brand}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {t.signInPrompt}
            </p>
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="px-6 py-2.5 text-sm font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800 transition-colors"
            >
              {t.signIn}
            </button>
          </div>
        ) : tab === 'overview' ? (
          <OverviewView
            lang={lang}
            user={user}
            conversations={recentConvs}
            ocrDocs={recentOcrDocs}
            onNavigate={(next) => handleNavClick(next)}
            onOpenConversation={(id) => {
              setActiveConvId(id);
              setTab('chat');
            }}
            onOpenOcrDoc={(id) => {
              setActiveOcrId(id);
              setTab('ocr');
            }}
            onSignIn={() => void signInWithGoogle()}
          />
        ) : tab === 'chat' && user ? (
          <ChatView
            lang={lang}
            user={user}
            providers={providers}
            activeConversationId={activeConvId}
            onSelectConversation={setActiveConvId}
            onOpenProviders={() => setTab('providers')}
          />
        ) : tab === 'ocr' && user ? (
          <OcrView
            lang={lang}
            user={user}
            activeDocId={activeOcrId}
            onSelectDoc={setActiveOcrId}
          />
        ) : tab === 'files' && user ? (
          <FilesView lang={lang} />
        ) : tab === 'providers' && user ? (
          <ProvidersView lang={lang} providers={providers} onRefresh={loadProviders} />
        ) : tab === 'android' && user ? (
          <AndroidSyncView lang={lang} />
        ) : (
          <SettingsView lang={lang} />
        )}
      </main>

      {/* Quiet Footer (hidden inside full-height chat/OCR split editors) */}
      {tab !== 'chat' && tab !== 'ocr' && (
        <footer className="border-t border-slate-200 dark:border-slate-800 px-6 py-5 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-4">
          <span>{t.brand}</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => void updatePreferences({ language: lang === 'en' ? 'ar' : 'en' })}
              className="hover:text-slate-900 dark:hover:text-slate-100"
            >
              {lang === 'en' ? 'العربية' : 'English'}
            </button>
            <button
              type="button"
              onClick={() => handleNavClick('settings')}
              className="hover:text-slate-900 dark:hover:text-slate-100"
            >
              {t.navSettings}
            </button>
          </div>
        </footer>
      )}

      <OfflineBanner lang={lang} />
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <Shell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
