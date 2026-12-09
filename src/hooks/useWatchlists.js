import { useCallback, useEffect, useMemo, useState } from 'react';

const STORAGE_KEY = 'techstock-watchlists';

function loadWatchlists(fallback, storageKey) {
  try {
    const saved = localStorage.getItem(storageKey);
    if (!saved) return fallback;
    const parsed = JSON.parse(saved);
    return {
      India: Array.isArray(parsed.India) ? parsed.India : fallback.India,
      'United States': Array.isArray(parsed['United States']) ? parsed['United States'] : fallback['United States'],
    };
  } catch (error) {
    console.error('Unable to load saved watchlists.', error);
    return fallback;
  }
}

export function useWatchlists(fallback, userId = 'guest') {
  const storageKey = `${STORAGE_KEY}:${userId}`;
  const [watchlistsByUser, setWatchlistsByUser] = useState(() => ({
    [storageKey]: loadWatchlists(fallback, storageKey),
  }));
  const hasSavedWatchlists = Object.prototype.hasOwnProperty.call(watchlistsByUser, storageKey);
  const loadedWatchlists = useMemo(
    () => hasSavedWatchlists ? null : loadWatchlists(fallback, storageKey),
    [fallback, hasSavedWatchlists, storageKey],
  );
  const watchlists = hasSavedWatchlists ? watchlistsByUser[storageKey] : loadedWatchlists;

  const setWatchlists = useCallback((update) => {
    setWatchlistsByUser((current) => {
      const currentWatchlists = Object.prototype.hasOwnProperty.call(current, storageKey)
        ? current[storageKey]
        : loadWatchlists(fallback, storageKey);
      const nextWatchlists = typeof update === 'function' ? update(currentWatchlists) : update;
      return { ...current, [storageKey]: nextWatchlists };
    });
  }, [fallback, storageKey]);

  useEffect(() => {
    if (!Object.prototype.hasOwnProperty.call(watchlistsByUser, storageKey)) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(watchlistsByUser[storageKey]));
    } catch (error) {
      console.error('Unable to save watchlists.', error);
    }
  }, [storageKey, watchlistsByUser]);

  return [watchlists, setWatchlists];
}
