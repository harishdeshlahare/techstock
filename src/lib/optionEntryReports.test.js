import { describe, expect, it } from 'vitest';
import {
  addOptionEntryReport,
  createOptionEntryReport,
  serializeOptionEntryReports,
  serializeOptionEntryReportsCsv,
  updateOptionEntryReportQuote,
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
      premiumEntry: 125.5,
      premiumEntrySource: 'Groww delayed quote',
      premiumTarget1: 150,
      premiumTarget2: 180,
      confirmedAt: '2026-12-09T06:00:00.000Z',
    });

    expect(report).toMatchObject({
      signalStatus: 'Confirmed',
      direction: 'Long',
      entryTrigger: 25010,
      stop: 24900,
      target1: 25120,
      target2: 25200,
      premiumEntry: 125.5,
      premiumTarget1: 150,
      premiumTarget2: 180,
      premiumTarget1HitAt: null,
    });
    const reports = addOptionEntryReport([], report);
    expect(addOptionEntryReport(reports, report)).toBe(reports);
    expect(JSON.parse(serializeOptionEntryReports(reports, '2026-12-09T06:01:00.000Z')))
      .toMatchObject({ schemaVersion: 1, entries: [report] });
  });

  it('records premium target hits once and exports report fields to CSV', () => {
    const report = {
      id: 'NIFTY-2026-12-15-25000-CE|15min|1',
      contractSymbol: 'NIFTY-2026-12-15-25000-CE',
      indexName: 'NIFTY 50',
      premiumEntry: 125.5,
      premiumEntrySource: 'Groww delayed quote',
      premiumTarget1: 150,
      premiumTarget2: 180,
      premiumTarget1HitAt: null,
      premiumTarget1HitPrice: null,
      premiumTarget2HitAt: null,
      premiumTarget2HitPrice: null,
    };
    const reports = [report];
    expect(updateOptionEntryReportQuote(reports, report.id, 149)).toBe(reports);
    const target1Hit = updateOptionEntryReportQuote(reports, report.id, 151, '2026-12-09T06:30:00.000Z');
    expect(target1Hit[0]).toMatchObject({
      premiumTarget1HitAt: '2026-12-09T06:30:00.000Z',
      premiumTarget1HitPrice: 151,
      premiumTarget2HitAt: null,
    });
    const bothTargetsHit = updateOptionEntryReportQuote(target1Hit, report.id, 181, '2026-12-09T06:31:00.000Z');
    expect(bothTargetsHit[0]).toMatchObject({
      premiumTarget1HitPrice: 151,
      premiumTarget2HitAt: '2026-12-09T06:31:00.000Z',
      premiumTarget2HitPrice: 181,
    });

    const csv = serializeOptionEntryReportsCsv(bothTargetsHit);
    expect(csv).toContain('Option premium entry');
    expect(csv).toContain('Estimated option premium target 1');
    expect(csv).toContain('Premium target 2 hit price');
    expect(csv).toContain('"NIFTY-2026-12-15-25000-CE"');
  });
});
