import { describe, expect, it } from 'vitest';
import {
  addOptionEntryReport,
  createOptionEntryReport,
  serializeOptionEntryReports,
} from './optionEntryReports.js';

describe('confirmed option entry reports', () => {
  it('creates a stable report snapshot and avoids duplicate candle entries', () => {
    const report = createOptionEntryReport({
      contract: {
        symbol: 'NIFTY-2026-12-15-25000-CE',
        indexId: 'nifty',
        optionType: 'CE',
        strike: 25000,
        expiryDate: '2026-12-15',
      },
      indexName: 'NIFTY 50',
      setup: {
        signalStatus: 'Confirmed',
        setupDirection: 'Long',
        trend: 'Bullish',
        candleTime: 1_797_000_000,
        entry: 25010,
        stop: 24900,
        target1: 25120,
        target2: 25200,
      },
      underlyingPrice: 25050,
      timeframe: '15min',
      candleDate: '09 Dec 2026, 11:30',
      confirmedAt: '2026-12-09T06:00:00.000Z',
    });

    expect(report).toMatchObject({
      signalStatus: 'Confirmed',
      direction: 'Long',
      entryTrigger: 25010,
      stop: 24900,
      target1: 25120,
      target2: 25200,
    });
    const reports = addOptionEntryReport([], report);
    expect(addOptionEntryReport(reports, report)).toBe(reports);
    expect(JSON.parse(serializeOptionEntryReports(reports, '2026-12-09T06:01:00.000Z')))
      .toMatchObject({ schemaVersion: 1, entries: [report] });
  });
});
