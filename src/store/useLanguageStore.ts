import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from '../../firebase.config';
import { translations, TranslationKey } from '../i18n/translations';
import { isDemoMode } from '../services/mockStorage';

export type Language = 'fr' | 'en';

interface LanguageState {
  language: Language;
  erasmusMode: boolean;
  initializeLanguage: () => Promise<void>;
  setErasmusMode: (enabled: boolean) => Promise<void>;
  syncLanguageWithFirestore: (uid?: string) => Promise<void>;
  loadLanguageFromFirestore: (uid: string) => Promise<void>;
  t: (key: TranslationKey, params?: Record<string, string>) => string;
}

const STORAGE_KEY = '@coloc_erasmus_mode';

let hasLoadedLocalLanguage = false;
let localLanguageMutationVersion = 0;

export const useLanguageStore = create<LanguageState>((set, get) => ({
  language: 'fr',
  erasmusMode: false,

  initializeLanguage: async () => {
    try {
      const saved = await AsyncStorage.getItem(STORAGE_KEY);
      if (saved !== null) {
        const isErasmus = saved === 'true';
        set({
          erasmusMode: isErasmus,
          language: isErasmus ? 'en' : 'fr',
        });
      }
    } catch {
      // Fallback to fr
    } finally {
      hasLoadedLocalLanguage = true;
    }

    const currentUid = auth?.currentUser?.uid;
    if (!isDemoMode() && currentUid) {
      void get().loadLanguageFromFirestore(currentUid);
    }
  },

  syncLanguageWithFirestore: async (uid?: string) => {
    if (isDemoMode()) return;
    const currentAuthUid = auth?.currentUser?.uid;
    const targetUid = uid || currentAuthUid;
    if (!targetUid || !currentAuthUid || currentAuthUid !== targetUid) {
      return;
    }

    try {
      await updateDoc(doc(db, 'users', targetUid), {
        language: get().language,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // Non-blocking: fail silently when offline or user doc is unavailable
    }
  },

  loadLanguageFromFirestore: async (uid: string) => {
    if (isDemoMode() || !uid) return;
    const currentAuthUid = auth?.currentUser?.uid;
    if (!currentAuthUid || currentAuthUid !== uid) {
      return;
    }

    const versionAtStart = localLanguageMutationVersion;

    try {
      const snap = await getDoc(doc(db, 'users', uid));
      if (!snap.exists() || localLanguageMutationVersion !== versionAtStart) {
        return;
      }

      const remoteLang = snap.data()?.language;
      if (remoteLang === 'fr' || remoteLang === 'en') {
        const isErasmus = remoteLang === 'en';
        hasLoadedLocalLanguage = true;
        set({
          language: remoteLang,
          erasmusMode: isErasmus,
        });
        try {
          await AsyncStorage.setItem(STORAGE_KEY, isErasmus ? 'true' : 'false');
        } catch {
          // Non-blocking
        }
      } else {
        if (!hasLoadedLocalLanguage) {
          try {
            const saved = await AsyncStorage.getItem(STORAGE_KEY);
            if (saved !== null && localLanguageMutationVersion === versionAtStart) {
              const isErasmus = saved === 'true';
              set({
                erasmusMode: isErasmus,
                language: isErasmus ? 'en' : 'fr',
              });
            }
          } catch {
            // Keep default
          } finally {
            hasLoadedLocalLanguage = true;
          }
        }
        await get().syncLanguageWithFirestore(uid);
      }
    } catch {
      // Non-blocking: keep local language when offline
    }
  },

  setErasmusMode: async (enabled: boolean) => {
    const lang: Language = enabled ? 'en' : 'fr';
    hasLoadedLocalLanguage = true;
    localLanguageMutationVersion += 1;
    set({
      erasmusMode: enabled,
      language: lang,
    });
    try {
      await AsyncStorage.setItem(STORAGE_KEY, enabled ? 'true' : 'false');
    } catch {
      // Non-blocking
    }
    void get().syncLanguageWithFirestore();
  },

  t: (key: TranslationKey, params?: Record<string, string>): string => {
    const lang = get().language;
    const dict = translations[lang] || translations.fr;
    let text: string = (dict as any)[key] || (translations.fr as any)[key] || key;

    if (params) {
      Object.entries(params).forEach(([paramKey, val]) => {
        text = text.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), val);
      });
    }

    return text;
  },
}));

export default useLanguageStore;
