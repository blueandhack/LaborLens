import { useEffect, useState } from 'react';
import { english, initialLanguage, LanguageContext, loadTranslation, storageKey } from './language';

// Always prerender in English. Restore only a reader's explicit choice, without
// changing the route, remounting forms or downloading unused translations.
export default function LanguageProvider({ children }) {
  const [requested, setRequested] = useState(initialLanguage);
  const [t, setTranslation] = useState(() => english);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (requested === t.language) return;
    let current = true;
    loadTranslation(requested).then(next => {
      if (current) setTranslation(() => next);
    }).catch(() => {
      if (current) {
        setRequested(t.language);
        setFailed(true);
      }
    });
    return () => { current = false; };
  }, [requested, t]);

  useEffect(() => {
    document.documentElement.lang = t.language;
  }, [t]);

  function changeLanguage(language) {
    setFailed(false);
    setRequested(language);
    try { localStorage.setItem(storageKey, language); } catch { /* Keep the in-memory choice. */ }
  }

  return (
    <LanguageContext.Provider value={{ t, requested, changeLanguage }}>
      {failed && <p role="alert">{t('Could not load the language. Please try again.')}</p>}
      {children}
    </LanguageContext.Provider>
  );
}
