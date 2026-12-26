import { formatMessage } from './format.js';
import { Fragment, createElement, createContext, useContext } from 'react';

export const languages = {
  en: 'English',
  es: 'Español',
  'zh-CN': '简体中文',
  hi: 'हिन्दी',
  'ko-KR': '한국어',
  vi: 'Tiếng Việt',
  th: 'ไทย',
};
export const storageKey = 'laborlens-language';

export function initialLanguage() {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (Object.hasOwn(languages, saved)) return saved;
    } catch { /* Storage is optional. */ }
  }
  return 'en';
}

// Vite serves catalogs as JS modules. Only direct Node imports need a JSON attribute.
const catalogOptions = import.meta.env ? undefined : { with: { type: 'json' } };

export async function loadTranslation(language) {
  if (language === 'es') return translator(language, (await import('./es.json', catalogOptions)).default);
  if (language === 'zh-CN') return translator(language, (await import('./zh-CN.json', catalogOptions)).default);
  if (language === 'hi') return translator(language, (await import('./hi.json', catalogOptions)).default);
  if (language === 'ko-KR') return translator(language, (await import('./ko-KR.json', catalogOptions)).default);
  if (language === 'vi') return translator(language, (await import('./vi.json', catalogOptions)).default);
  if (language === 'th') return translator(language, (await import('./th.json', catalogOptions)).default);
  return english;
}

// English is the fallback. Numbered slots let translations reorder data and
// inline React elements without treating either as HTML or translating records.
function translator(language, messages = {}) {
  function t(key, ...values) {
    const message = typeof key === 'string' && Object.hasOwn(messages, key) ? messages[key] : key;
    if (!values.length || typeof message !== 'string') return message;
    if (values.every(value => typeof value === 'string' || typeof value === 'number')) {
      return formatMessage(message, ...values);
    }
    return message.split(/\{(\d+)\}/).map((part, i) =>
      i % 2 ? createElement(Fragment, { key: part }, values[part]) : part
    );
  }
  t.language = language;
  // Keep Thai dates aligned with the Gregorian filing years in the US records.
  t.locale = { en: 'en-US', es: 'es-US', th: 'th-TH-u-ca-gregory' }[language] ?? language;
  return t;
}

export const english = translator('en');
export const LanguageContext = createContext({ t: english, requested: 'en' });
export function useTranslation() {
  return useContext(LanguageContext).t;
}
