import { useEffect, useState } from 'react';
import { getJSON } from './api';

// Place suggestions from the server: ZIP codes, wage areas and counties.
export function usePlaces(query, enabled) {
  const [response, setResponse] = useState({ key: null, places: [], error: false });
  const text = query.trim();
  useEffect(() => {
    if (!enabled || text.length < 2) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => getJSON('/api/wages/places?q=' + encodeURIComponent(text), { signal: controller.signal })
      .then(places => setResponse({ key: text, places, error: false }))
      .catch(() => { if (!controller.signal.aborted) setResponse({ key: text, places: [], error: true }); }), 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [text, enabled]);
  if (text.length < 2) return { places: [], status: 'Type a ZIP code, city, metro area or county.' };
  if (response.key !== text) return { places: [], status: 'Finding places…' };
  return { places: response.places, status: response.error ? 'Places could not load. Please try again.' : 'No wage area matches. Try a five-digit ZIP code or a county name.' };
}
