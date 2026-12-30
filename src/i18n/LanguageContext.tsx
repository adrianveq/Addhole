import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  SUPPORTED_LANGUAGES,
  translations,
  type Language,
  type TranslationKey,
} from "./translations";
import { safeGetItem, safeSetItem } from "../utils/safeStorage";

const STORAGE_KEY = "addhole_language";

function isLanguage(value: string | null): value is Language {
  return value !== null && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

export function getLanguageFromUrl(): Language | null {
  try {
    const firstSegment = window.location.pathname
      .split("/")
      .filter(Boolean)[0]
      ?.toLowerCase();
    if (isLanguage(firstSegment ?? null)) return firstSegment as Language;

    const param = new URLSearchParams(window.location.search).get("lang")?.toLowerCase() ?? null;
    if (isLanguage(param)) return param;
  } catch {
    // ignore URL errors
  }
  return null;
}

export function getSavedLanguage(): Language {
  const fromUrl = getLanguageFromUrl();
  if (fromUrl) return fromUrl;
  const saved = safeGetItem(STORAGE_KEY);
  if (isLanguage(saved)) return saved;
  return "en";
}

export function translate(
  lang: Language,
  key: TranslationKey,
  vars?: Record<string, string | number>
): string {
  const dict = translations[lang] as Record<string, string>;
  const fallback = translations.en as Record<string, string>;
  let text = dict[key] ?? fallback[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.split(`{${k}}`).join(String(v));
    }
  }
  return text;
}

interface LanguageContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: "en",
  setLang: () => {},
  t: (key, vars) => translate("en", key, vars),
});

function stripLanguageFromUrl(): void {
  try {
    const url = new URL(window.location.href);
    const segments = url.pathname.split("/").filter(Boolean);
    const isLangRoot = segments.length === 1 && isLanguage(segments[0].toLowerCase());
    const hasLangParam = url.searchParams.has("lang");
    if (isLangRoot || hasLangParam) {
      url.searchParams.delete("lang");
      const nextPath = isLangRoot ? "/" : url.pathname;
      window.history.replaceState(null, "", `${nextPath}${url.search}${url.hash}`);
    }
  } catch {
    // ignore history errors
  }
}

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Language>(getSavedLanguage);

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    safeSetItem(STORAGE_KEY, next);
    stripLanguageFromUrl();
  }, []);

  useEffect(() => {
    const fromUrl = getLanguageFromUrl();
    if (fromUrl) {
      safeSetItem(STORAGE_KEY, fromUrl);
      stripLanguageFromUrl();
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const onPopState = () => {
      const fromUrl = getLanguageFromUrl();
      if (fromUrl) setLangState(fromUrl);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translate(lang, key, vars),
    [lang]
  );

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
};

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}

export function useT() {
  return useContext(LanguageContext).t;
}
