export function getEntryAlertStorageKey(userId) {
  return `techstock-entry-alerts:${userId}`;
}

export function parseEntryAlerts(serialized) {
  const alerts = JSON.parse(serialized);
  if (!Array.isArray(alerts) || alerts.some((alert) => (
    !alert
    || typeof alert.id !== 'string'
    || !['stock', 'option'].includes(alert.category)
    || typeof alert.title !== 'string'
    || typeof alert.symbol !== 'string'
    || typeof alert.createdAt !== 'string'
  ))) {
    throw new Error('Saved alerts have an invalid format.');
  }
  return alerts;
}

export function addEntryAlert(alerts, alert) {
  if (alerts.some((existing) => existing.id === alert.id)) return alerts;
  return [alert, ...alerts];
}

export function markEntryAlertRead(alerts, alertId, readAt = new Date().toISOString()) {
  if (!alerts.some((alert) => alert.id === alertId && !alert.readAt)) return alerts;
  return alerts.map((alert) => (
    alert.id === alertId ? { ...alert, readAt } : alert
  ));
}

export function markAllEntryAlertsRead(alerts, readAt = new Date().toISOString()) {
  if (!alerts.some((alert) => !alert.readAt)) return alerts;
  return alerts.map((alert) => (alert.readAt ? alert : { ...alert, readAt }));
}

export function deleteEntryAlert(alerts, alertId) {
  const nextAlerts = alerts.filter((alert) => alert.id !== alertId);
  return nextAlerts.length === alerts.length ? alerts : nextAlerts;
}
