export function createOptionEntryReport({
  contract,
  indexName,
  setup,
  underlyingPrice,
  timeframe,
  candleDate,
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
