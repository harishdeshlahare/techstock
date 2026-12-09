import { describe, expect, it } from 'vitest';
import {
  addEntryAlert,
  deleteEntryAlert,
  getEntryAlertStorageKey,
  markAllEntryAlertsRead,
  markEntryAlertRead,
  parseEntryAlerts,
} from './entryAlerts.js';

const firstAlert = {
  id: 'stock|RELIANCE|1day|2026-12-09',
  category: 'stock',
  title: 'Stock entry confirmed: RELIANCE',
  symbol: 'RELIANCE',
  createdAt: '2026-12-09T08:00:00.000Z',
  readAt: null,
};

describe('entry alert storage helpers', () => {
  it('keeps alerts scoped to each user', () => {
    expect(getEntryAlertStorageKey('user-a')).not.toBe(getEntryAlertStorageKey('user-b'));
  });

  it('rejects malformed saved data', () => {
    expect(parseEntryAlerts(JSON.stringify([firstAlert]))).toEqual([firstAlert]);
    expect(() => parseEntryAlerts(JSON.stringify([{ id: 'missing-fields' }]))).toThrow('Saved alerts have an invalid format.');
  });

  it('deduplicates confirmed alerts by id', () => {
    const alerts = [firstAlert];
    expect(addEntryAlert(alerts, firstAlert)).toBe(alerts);
    expect(addEntryAlert(alerts, { ...firstAlert, id: 'another-alert' })).toHaveLength(2);
  });

  it('marks individual and all unread alerts as read', () => {
    const secondAlert = { ...firstAlert, id: 'second-alert' };
    const alerts = [firstAlert, secondAlert];
    expect(markEntryAlertRead(alerts, firstAlert.id, 'read-time')[0].readAt).toBe('read-time');
    expect(markAllEntryAlertsRead(alerts, 'all-read-time').map((alert) => alert.readAt))
      .toEqual(['all-read-time', 'all-read-time']);
  });

  it('deletes only the requested alert', () => {
    const secondAlert = { ...firstAlert, id: 'second-alert' };
    expect(deleteEntryAlert([firstAlert, secondAlert], firstAlert.id)).toEqual([secondAlert]);
  });
});
