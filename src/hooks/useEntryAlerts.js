import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addEntryAlert,
  deleteEntryAlert,
  getEntryAlertStorageKey,
  markAllEntryAlertsRead,
  markEntryAlertRead,
  parseEntryAlerts,
} from '../lib/entryAlerts.js';

export function useEntryAlerts(userId) {
  const storageKey = userId ? getEntryAlertStorageKey(userId) : '';
  const alertsRef = useRef([]);
  const canPersistRef = useRef(true);
  const loadedKeyRef = useRef('');
  const [state, setState] = useState({
    storageKey: '',
    alerts: [],
    error: '',
    loading: false,
  });
  const currentState = state.storageKey === storageKey
    ? state
    : { alerts: [], error: '', loading: Boolean(storageKey) };

  useEffect(() => {
    alertsRef.current = [];
    loadedKeyRef.current = storageKey;
    canPersistRef.current = true;
    let loadErrorMessage = '';
    if (storageKey) {
      try {
        const saved = window.localStorage.getItem(storageKey);
        alertsRef.current = saved ? parseEntryAlerts(saved) : [];
      } catch (loadError) {
        canPersistRef.current = false;
        console.error('Unable to load saved entry alerts.', loadError);
        loadErrorMessage = `Unable to load saved alerts: ${loadError.message || 'storage is unavailable.'}`;
      }
    }

    const timer = window.setTimeout(() => {
      setState((current) => current.storageKey === storageKey
        ? { ...current, error: loadErrorMessage, loading: false }
        : {
          storageKey,
          alerts: alertsRef.current,
          error: loadErrorMessage,
          loading: false,
        });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [storageKey]);

  const persist = useCallback((nextAlerts) => {
    if (
      !storageKey
      || loadedKeyRef.current !== storageKey
      || !canPersistRef.current
      || nextAlerts === alertsRef.current
    ) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(nextAlerts));
      alertsRef.current = nextAlerts;
      setState({ storageKey, alerts: nextAlerts, error: '', loading: false });
    } catch (saveError) {
      console.error('Unable to save entry alerts.', saveError);
      setState((current) => ({
        storageKey,
        alerts: current.storageKey === storageKey ? current.alerts : alertsRef.current,
        error: `Unable to save alerts: ${saveError.message || 'storage is unavailable.'}`,
        loading: false,
      }));
    }
  }, [storageKey]);

  const addAlert = useCallback((alert) => {
    const nextAlerts = addEntryAlert(alertsRef.current, alert);
    if (nextAlerts === alertsRef.current) return false;
    persist(nextAlerts);
    return true;
  }, [persist]);

  const markRead = useCallback((alertId) => {
    persist(markEntryAlertRead(alertsRef.current, alertId));
  }, [persist]);

  const markAllRead = useCallback(() => {
    persist(markAllEntryAlertsRead(alertsRef.current));
  }, [persist]);

  const removeAlert = useCallback((alertId) => {
    persist(deleteEntryAlert(alertsRef.current, alertId));
  }, [persist]);

  return {
    alerts: currentState.alerts,
    error: currentState.error,
    loading: currentState.loading,
    addAlert,
    markRead,
    markAllRead,
    removeAlert,
  };
}
