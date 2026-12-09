import { useCallback, useEffect, useMemo, useState } from 'react';

const STORAGE_KEY = 'techstock-trade-history';

function loadTradeHistory(storageKey) {
  try {
    const saved = localStorage.getItem(storageKey);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error('Unable to load trade history.', error);
    return [];
  }
}

export function useTradeHistory(userId = 'guest') {
  const storageKey = `${STORAGE_KEY}:${userId}`;
  const [historyByUser, setHistoryByUser] = useState(() => ({
    [storageKey]: loadTradeHistory(storageKey),
  }));
  const hasSavedHistory = Object.prototype.hasOwnProperty.call(historyByUser, storageKey);
  const loadedHistory = useMemo(
    () => hasSavedHistory ? null : loadTradeHistory(storageKey),
    [hasSavedHistory, storageKey],
  );
  const trades = hasSavedHistory ? historyByUser[storageKey] : loadedHistory;

  const setTrades = useCallback((update) => {
    setHistoryByUser((current) => {
      const currentTrades = Object.prototype.hasOwnProperty.call(current, storageKey)
        ? current[storageKey]
        : loadTradeHistory(storageKey);
      const nextTrades = typeof update === 'function' ? update(currentTrades) : update;
      return { ...current, [storageKey]: nextTrades };
    });
  }, [storageKey]);

  useEffect(() => {
    if (!Object.prototype.hasOwnProperty.call(historyByUser, storageKey)) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(historyByUser[storageKey]));
    } catch (error) {
      console.error('Unable to save trade history.', error);
    }
  }, [historyByUser, storageKey]);

  return [trades, setTrades];
}
