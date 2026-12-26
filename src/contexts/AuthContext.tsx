import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import type { Lang } from '../lib/i18n';
import type { ProviderId } from '../lib/api';

export interface LinkedDevice {
  id: string;
  label: string;
  platform: 'web' | 'android';
  lastSeenAt: string;
}

export interface UserPreferences {
  displayName: string;
  language: Lang;
  theme: 'light' | 'dark';
  defaultProvider: ProviderId;
  defaultModel: string;
  retentionDays: number;
  devices: LinkedDevice[];
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  prefs: UserPreferences;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  authError: string | null;
}

const DEFAULT_PREFS: UserPreferences = {
  displayName: 'User',
  language: 'en',
  theme: 'light',
  defaultProvider: 'gemini',
  defaultModel: 'gemini-helium',
  retentionDays: 90,
  devices: [],
};

const AuthContext = createContext<AuthContextValue | null>(null);

function detectWebDeviceId(): string {
  try {
    const key = 'bayan_device_id';
    let id = localStorage.getItem(key);
    if (!id) {
      id = `web_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return 'web_primary';
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFS);
  const [authError, setAuthError] = useState<string | null>(null);

  // Sync HTML dir/lang/dark class with preferences immediately
  useEffect(() => {
    document.documentElement.lang = prefs.language;
    document.documentElement.dir = prefs.language === 'ar' ? 'rtl' : 'ltr';
    if (prefs.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [prefs.language, prefs.theme]);

  useEffect(() => {
    const savedLang = (() => {
      try {
        return (localStorage.getItem('bayan_lang') as Lang) || null;
      } catch {
        return null;
      }
    })();
    const savedTheme = (() => {
      try {
        return (localStorage.getItem('bayan_theme') as 'light' | 'dark') || null;
      } catch {
        return null;
      }
    })();
    if (savedLang || savedTheme) {
      setPrefs((prev) => ({
        ...prev,
        language: savedLang === 'ar' ? 'ar' : savedLang === 'en' ? 'en' : prev.language,
        theme: savedTheme === 'dark' ? 'dark' : savedTheme === 'light' ? 'light' : prev.theme,
      }));
    }

    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setAuthReady(true);
        return;
      }
      try {
        const userRef = doc(db, 'users', nextUser.uid);
        const snap = await getDoc(userRef);
        const deviceId = detectWebDeviceId();
        const currentDevice: LinkedDevice = {
          id: deviceId,
          label: 'Web Workspace',
          platform: 'web',
          lastSeenAt: new Date().toISOString(),
        };

        if (snap.exists()) {
          const data = snap.data() as Partial<UserPreferences>;
          const existingDevices = Array.isArray(data.devices) ? data.devices : [];
          const nextDevices = [
            currentDevice,
            ...existingDevices.filter((d) => d.id !== deviceId),
          ].slice(0, 5);

          setPrefs({
            displayName: data.displayName || nextUser.displayName || 'User',
            language: data.language === 'ar' ? 'ar' : 'en',
            theme: data.theme === 'dark' ? 'dark' : 'light',
            defaultProvider: data.defaultProvider || 'gemini',
            defaultModel: data.defaultModel || 'gemini-helium',
            retentionDays: typeof data.retentionDays === 'number' ? data.retentionDays : 90,
            devices: nextDevices,
          });
        } else {
          const initialPrefs: UserPreferences = {
            displayName: (nextUser.displayName || 'User').slice(0, 120),
            language: savedLang === 'ar' ? 'ar' : 'en',
            theme: savedTheme === 'dark' ? 'dark' : 'light',
            defaultProvider: 'gemini',
            defaultModel: 'gemini-helium',
            retentionDays: 90,
            devices: [currentDevice],
          };
          await setDoc(userRef, {
            ownerId: nextUser.uid,
            ...initialPrefs,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          if (nextUser.email) {
            await setDoc(doc(db, 'users', nextUser.uid, 'private', 'profile'), {
              ownerId: nextUser.uid,
              email: nextUser.email.slice(0, 200),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          setPrefs(initialPrefs);
        }
      } catch (err) {
        console.warn('Could not load user preferences:', err);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in failed.';
      setAuthError(msg);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
  }, []);

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferences>) => {
      setPrefs((prev) => {
        const next = { ...prev, ...patch };
        try {
          localStorage.setItem('bayan_lang', next.language);
          localStorage.setItem('bayan_theme', next.theme);
        } catch {
          // ignore storage restrictions
        }
        return next;
      });
      if (!user) return;
      const path = `users/${user.uid}`;
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          ...patch,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [user]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        prefs,
        signInWithGoogle,
        signOutUser,
        updatePreferences,
        authError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
