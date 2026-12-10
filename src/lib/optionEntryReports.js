export function createOptionEntryReport({
  contract,
  indexName,
  setup,
  underlyingPrice,
  timeframe,
  candleDate,
  premiumEntry = null,
  premiumEntrySource = null,
  premiumTarget1 = null,
  premiumTarget2 = null,
  confirmedAt = new Date().toISOString(),
}) {
  return {
    id: `${contract.symbol}|${timeframe}|${setup.candleTime}`,
    confirmedAt,
    contractSymbol: contract.symbol,
    indexId: contract.indexId,
    indexName,
    optionType: contract.optionType,
    strike: contract.strike,
    expiryDate: contract.expiryDate,
    timeframe,
    signalStatus: setup.signalStatus,
    direction: setup.setupDirection,
    trend: setup.trend,
    underlyingPrice,
    candleTime: setup.candleTime,
    candleDate,
    entryTrigger: setup.entry,
    stop: setup.stop,
    target1: setup.target1,
    target2: setup.target2,
    premiumEntry,
    premiumEntrySource,
    premiumTarget1,
    premiumTarget2,
    premiumTarget1HitAt: null,
    premiumTarget1HitPrice: null,
    premiumTarget2HitAt: null,
    premiumTarget2HitPrice: null,
  };
}

export function addOptionEntryReport(reports, report) {
  if (reports.some((existing) => existing.id === report.id)) return reports;
  return [report, ...reports];
}

export function serializeOptionEntryReports(reports, exportedAt = new Date().toISOString()) {
  return JSON.stringify({
    reportType: 'confirmed-option-entry-reports',
    schemaVersion: 1,
    exportedAt,
    entries: reports,
  }, null, 2);
}

export function updateOptionEntryReportQuote(reports, reportId, premium, checkedAt = new Date().toISOString()) {
  if (!Number.isFinite(premium) || premium < 0) return reports;
  let changed = false;
  const updatedReports = reports.map((report) => {
    if (report.id !== reportId) return report;

    const target1Hit = !report.premiumTarget1HitAt && Number.isFinite(report.premiumTarget1) &&
      premium >= report.premiumTarget1;
    const target2Hit = !report.premiumTarget2HitAt && Number.isFinite(report.premiumTarget2) &&
      premium >= report.premiumTarget2;
    if (!target1Hit && !target2Hit) return report;

    changed = true;
    return {
      ...report,
      ...(target1Hit ? { premiumTarget1HitAt: checkedAt, premiumTarget1HitPrice: premium } : {}),
      ...(target2Hit ? { premiumTarget2HitAt: checkedAt, premiumTarget2HitPrice: premium } : {}),
    };
  });
  return changed ? updatedReports : reports;
}

const OPTION_ENTRY_CSV_COLUMNS = [
  ['confirmedAt', 'Confirmed at'],
  ['contractSymbol', 'Contract'],
  ['indexName', 'Index'],
  ['optionType', 'Option type'],
  ['strike', 'Strike'],
  ['expiryDate', 'Expiry'],
  ['timeframe', 'Timeframe'],
  ['trend', 'Trend'],
  ['direction', 'Direction'],
  ['underlyingPrice', 'Underlying price at confirmation'],
  ['entryTrigger', 'Underlying entry trigger'],
  ['stop', 'Underlying stop'],
  ['target1', 'Underlying target 1'],
  ['target2', 'Underlying target 2'],
  ['premiumEntry', 'Option premium entry'],
  ['premiumEntrySource', 'Premium entry source'],
  ['premiumTarget1', 'Estimated option premium target 1'],
  ['premiumTarget1HitAt', 'Premium target 1 hit at'],
  ['premiumTarget1HitPrice', 'Premium target 1 hit price'],
  ['premiumTarget2', 'Estimated option premium target 2'],
  ['premiumTarget2HitAt', 'Premium target 2 hit at'],
  ['premiumTarget2HitPrice', 'Premium target 2 hit price'],
  ['candleDate', 'Signal candle date'],
];

function escapeCsvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function serializeOptionEntryReportsCsv(reports) {
  const rows = [
    OPTION_ENTRY_CSV_COLUMNS.map(([, label]) => label),
    ...reports.map((report) => OPTION_ENTRY_CSV_COLUMNS.map(([key]) => report[key])),
  ];
  return `\uFEFF${rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')}`;
}
