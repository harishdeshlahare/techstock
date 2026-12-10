import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { CandlestickSeries, createChart, HistogramSeries, LineSeries } from 'lightweight-charts';
import {
  buildGrowwOptionUrl,
  buildNiftyTrendSetup,
  buildOptionsTechnicalSetup,
  calculateOptionExpiryPnl,
  calculateOptionGreeks,
  estimateImpliedVolatility,
  estimateOptionPremium,
  getNextScheduledExpiryDate,
  getOptionLotSize,
  getOptionExpiryStatus,
  getOptionStrikeStep,
  getUpcomingScheduledExpiryDates,
  parseGrowwOptionUrl,
} from '../lib/options.js';
import { fetchYahooJson, getClosedCandles, parseYahooCandles } from '../lib/yahoo.js';
import { fetchGrowwOptionQuote } from '../lib/groww.js';
import { INDIAN_INDICES } from '../lib/indices.js';
import { backtestSignals } from '../lib/backtest.js';
import { calculateEMA, calculateRSI, calculateVWAP, getTrend } from '../lib/indicators.js';
import { findSupportResistance } from '../lib/levels.js';
import {
  addOptionEntryReport,
  createOptionEntryReport,
  serializeOptionEntryReports,
  serializeOptionEntryReportsCsv,
  updateOptionEntryReportQuote,
} from '../lib/optionEntryReports.js';

const OPTION_INDICES = INDIAN_INDICES;
const OPTION_ENTRY_REPORTS_STORAGE_KEY = 'techstock-option-entry-reports';
const OPTION_TIMEFRAMES = {
  '1min': { label: '1 minute', interval: '1m', range: '7d' },
  '5min': { label: '5 minutes', interval: '5m', range: '1mo' },
  '15min': { label: '15 minutes', interval: '15m', range: '1mo' },
  '1h': { label: '1 hour', interval: '60m', range: '1mo' },
  '1day': { label: 'Daily', interval: '1d', range: '6mo' },
};

function loadOptionEntryReports(storageKey) {
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (!saved) return { reports: [], error: '' };
    const reports = JSON.parse(saved);
    if (!Array.isArray(reports) || reports.some((report) => !report || typeof report.id !== 'string')) {
      throw new Error('Saved option entry reports have an invalid format.');
    }
    return { reports, error: '' };
  } catch (loadError) {
    console.error('Unable to load saved option entry reports.', loadError);
    return {
      reports: [],
      error: `Unable to load saved option entry reports: ${loadError.message || 'invalid report data.'}`,
    };
  }
}

function formatPrice(price) {
  return Number.isFinite(price)
    ? new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(price)
    : '—';
}

function formatRewardRisk(entry, stop, target) {
  const risk = Math.abs(entry - stop);
  const reward = Math.abs(target - entry);
  if (![risk, reward].every(Number.isFinite) || risk <= 0) return '—';
  return `1:${(reward / risk).toFixed(2)}`;
}

function formatExpiry(date) {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

function formatCandleDate(time, timeZone, timeframe) {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(timeframe === '1day' ? {} : { hour: '2-digit', minute: '2-digit' }),
    timeZone,
  }).format(new Date(time * 1000));
}

function formatUnderlyingMove(value, baseline) {
  if (!Number.isFinite(value) || !Number.isFinite(baseline) || baseline <= 0) return '—';
  const difference = value - baseline;
  const percent = (difference / baseline) * 100;
  const sign = difference > 0 ? '+' : '';
  return `${sign}${formatPrice(difference)} pts (${sign}${percent.toFixed(2)}%)`;
}

export default function OptionsPanel({
  selectedIndexId,
  onSelectIndex,
  onUnderlyingQuote,
  onEntryStatus,
  userId = 'guest',
  yahooApiBaseUrl,
}) {
  const [expiryDate, setExpiryDate] = useState(() => getNextScheduledExpiryDate('nifty'));
  const [strike, setStrike] = useState('');
  const [optionType, setOptionType] = useState('CE');
  const [autoDirection, setAutoDirection] = useState(true);
  const [contractUrlInput, setContractUrlInput] = useState('');
  const [analysisTimeframe, setAnalysisTimeframe] = useState('15min');
  const [backtestStrategy, setBacktestStrategy] = useState('support-resistance');
  const [premiumMovePoints, setPremiumMovePoints] = useState('100');
  const [premiumVolatility, setPremiumVolatility] = useState('15');
  const [premiumOverride, setPremiumOverride] = useState(null);
  const [lotCount, setLotCount] = useState('1');
  const [optionQuote, setOptionQuote] = useState(null);
  const [quoteRefreshKey, setQuoteRefreshKey] = useState(0);
  const [currentSpot, setCurrentSpot] = useState(null);
  const [quoteUpdatedAt, setQuoteUpdatedAt] = useState(null);
  const [underlyingCandles, setUnderlyingCandles] = useState([]);
  const [underlyingSetup, setUnderlyingSetup] = useState(null);
  const [showVolume, setShowVolume] = useState(true);
  const [showEMA, setShowEMA] = useState(true);
  const [showVWAP, setShowVWAP] = useState(true);
  const [showRSI, setShowRSI] = useState(true);
  const [showSR, setShowSR] = useState(true);
  const underlyingChartContainerRef = useRef(null);
  const underlyingChartFrameRef = useRef(null);
  const [chartFullscreen, setChartFullscreen] = useState(false);
  const [spotLoading, setSpotLoading] = useState(true);
  const [spotError, setSpotError] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const reportStorageKey = `${OPTION_ENTRY_REPORTS_STORAGE_KEY}:${userId}`;
  const [entryReportState, setEntryReportState] = useState(() => loadOptionEntryReports(reportStorageKey));
  const entryReportsRef = useRef(entryReportState.reports);
  const checkingOptionReportsRef = useRef(false);
  const [reportMessage, setReportMessage] = useState('');
  const [backtestResult, setBacktestResult] = useState(null);
  const [backtestLoading, setBacktestLoading] = useState(false);
  const [backtestError, setBacktestError] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const selectedIndex = OPTION_INDICES.find((index) => index.id === selectedIndexId) || OPTION_INDICES[0];

  let generatedUrl = '';
  let builderError = '';
  try {
    generatedUrl = buildGrowwOptionUrl({ indexId: selectedIndexId, expiryDate, strike, optionType });
  } catch (urlError) {
    builderError = urlError.message;
  }

  useEffect(() => {
    const controller = new AbortController();

    async function loadUnderlyingChart() {
      setSpotLoading(true);
      setSpotError('');
      setUnderlyingCandles([]);
      setUnderlyingSetup(null);
      setCurrentSpot(null);
      onUnderlyingQuote?.({ indexId: selectedIndex.id, price: null, setup: null });
      try {
        const selectedTimeframe = OPTION_TIMEFRAMES[analysisTimeframe];
        const params = new URLSearchParams({
          interval: selectedTimeframe.interval,
          range: selectedTimeframe.range,
          events: 'div,splits',
        });
        const data = await fetchYahooJson(
          `/api/yahoo/v8/finance/chart/${encodeURIComponent(selectedIndex.yahooSymbol)}?${params}`,
          yahooApiBaseUrl,
          { ttl: 30_000, signal: controller.signal },
        );
        const result = data.chart?.result?.[0];
        const candles = getClosedCandles(parseYahooCandles(result), result, analysisTimeframe);
        const quote = Number(result?.meta?.regularMarketPrice);
        const latestClose = candles.at(-1)?.close;
        const price = Number.isFinite(quote) && quote > 0 ? quote : latestClose;
        if (data.chart?.error || candles.length < 22 || !Number.isFinite(price)) {
          throw new Error(data.chart?.error?.description || `At least 22 completed ${selectedTimeframe.label} index candles are required.`);
        }
        if (controller.signal.aborted) return;
        setUnderlyingCandles(candles);
        const setup = buildNiftyTrendSetup(candles, {
          interval: analysisTimeframe,
          timeZone: result.meta?.exchangeTimezoneName || 'Asia/Kolkata',
        });
        setUnderlyingSetup(setup);
        setCurrentSpot({
          price,
          source: Number.isFinite(quote) && quote > 0 ? 'Yahoo Finance index quote' : `Last completed ${selectedTimeframe.label} close`,
        });
        setQuoteUpdatedAt(new Date());
        onUnderlyingQuote?.({ indexId: selectedIndex.id, price, setup });
        const step = getOptionStrikeStep(selectedIndex.id);
        setStrike((currentStrike) => currentStrike || String(Math.round(price / step) * step));
      } catch (quoteError) {
        if (!controller.signal.aborted) {
          setSpotError(quoteError.message || `Unable to load the ${selectedTimeframe.label} underlying chart.`);
          setUnderlyingCandles([]);
          setUnderlyingSetup(null);
        }
      } finally {
        if (!controller.signal.aborted) setSpotLoading(false);
      }
    }

    loadUnderlyingChart();
    return () => controller.abort();
  }, [selectedIndex.id, selectedIndex.yahooSymbol, yahooApiBaseUrl, analysisTimeframe, onUnderlyingQuote]);

  useEffect(() => {
    let active = true;
    let controller;
    async function refreshUnderlyingSetup() {
      controller?.abort();
      controller = new AbortController();
      try {
        const selectedTimeframe = OPTION_TIMEFRAMES[analysisTimeframe];
        const params = new URLSearchParams({
          interval: selectedTimeframe.interval,
          range: selectedTimeframe.range,
          events: 'div,splits',
        });
        const data = await fetchYahooJson(
          `/api/yahoo/v8/finance/chart/${encodeURIComponent(selectedIndex.yahooSymbol)}?${params}`,
          yahooApiBaseUrl,
          { ttl: 0, force: true, signal: controller.signal },
        );
        const result = data.chart?.result?.[0];
        const candles = getClosedCandles(parseYahooCandles(result), result, analysisTimeframe);
        if (data.chart?.error || candles.length < 22) return;
        const quote = Number(result?.meta?.regularMarketPrice);
        const latestClose = candles.at(-1)?.close;
        const price = Number.isFinite(quote) && quote > 0 ? quote : latestClose;
        if (active && Number.isFinite(price) && price > 0) {
          const setup = buildNiftyTrendSetup(candles, {
            interval: analysisTimeframe,
            timeZone: result?.meta?.exchangeTimezoneName || 'Asia/Kolkata',
          });
          const updatedAt = new Date();
          setUnderlyingCandles(candles);
          setUnderlyingSetup(setup);
          setCurrentSpot({
            price,
            source: Number.isFinite(quote) && quote > 0
              ? 'Yahoo Finance index quote'
              : `Last completed ${selectedTimeframe.label} close`,
          });
          setQuoteUpdatedAt(updatedAt);
          onUnderlyingQuote?.({ indexId: selectedIndex.id, price, setup });
        }
      } catch {
        if (controller.signal.aborted) return;
      }
    }
    const timer = window.setInterval(refreshUnderlyingSetup, 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
      controller?.abort();
    };
  }, [selectedIndex.id, selectedIndex.yahooSymbol, yahooApiBaseUrl, analysisTimeframe, expiryDate, strike, onUnderlyingQuote]);

  useEffect(() => {
    if (autoDirection && underlyingSetup?.optionType && optionType !== underlyingSetup.optionType) {
      setOptionType(underlyingSetup.optionType);
    }
  }, [autoDirection, underlyingSetup?.optionType, optionType]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setChartFullscreen(document.fullscreenElement === underlyingChartFrameRef.current);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  useEffect(() => {
    const container = underlyingChartContainerRef.current;
    if (!container || !underlyingCandles.length) return undefined;
    const styles = getComputedStyle(container);
    const chart = createChart(container, {
      width: container.clientWidth,
      height: 420,
      layout: {
        background: { color: styles.getPropertyValue('--panel-background').trim() || '#111923' },
        textColor: styles.getPropertyValue('--app-text').trim() || '#d5d9e0',
      },
      grid: { vertLines: { color: 'rgba(125, 140, 160, 0.12)' }, horzLines: { color: 'rgba(125, 140, 160, 0.12)' } },
      rightPriceScale: { borderColor: 'rgba(125, 140, 160, 0.3)' },
      timeScale: { borderColor: 'rgba(125, 140, 160, 0.3)', timeVisible: true, secondsVisible: false },
    });
    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#24a884',
      downColor: '#e35d6a',
      borderVisible: false,
      wickUpColor: '#24a884',
      wickDownColor: '#e35d6a',
      priceLineVisible: true,
    });
    candleSeries.setData(underlyingCandles);
    const ema9Series = chart.addSeries(LineSeries, { color: '#f0b44d', lineWidth: 2, title: 'EMA 9', visible: showEMA });
    ema9Series.setData(calculateEMA(underlyingCandles, 9));
    const ema21Series = chart.addSeries(LineSeries, { color: '#62a6e8', lineWidth: 2, title: 'EMA 21', visible: showEMA });
    ema21Series.setData(calculateEMA(underlyingCandles, 21));
    const vwapSeries = chart.addSeries(LineSeries, { color: '#b986d9', lineWidth: 1, title: 'VWAP', visible: showVWAP });
    vwapSeries.setData(calculateVWAP(underlyingCandles, 'Asia/Kolkata'));
    chart.addPane();
    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: '',
      visible: showVolume,
    }, 1);
    volumeSeries.setData(underlyingCandles.map((candle) => ({
      time: candle.time,
      value: candle.volume,
      color: candle.close >= candle.open ? '#24a884' : '#e35d6a',
    })));
    chart.addPane();
    const rsiSeries = chart.addSeries(LineSeries, { color: '#b986d9', lineWidth: 2, title: 'RSI 14', visible: showRSI }, 2);
    rsiSeries.setData(calculateRSI(underlyingCandles, 14));
    rsiSeries.createPriceLine({ price: 70, color: '#e35d6a', lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
    rsiSeries.createPriceLine({ price: 30, color: '#24a884', lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
    chart.panes().forEach((pane, index) => pane.setStretchFactor([0.62, 0.18, 0.2][index] || 0.2));

    const addReference = (price, title, color, lineStyle = 2, lineWidth = 1) => {
      if (!Number.isFinite(price)) return;
      candleSeries.createPriceLine({ price, title, color, lineStyle, lineWidth, axisLabelVisible: true });
    };
    if (showSR) {
      const levels = findSupportResistance(underlyingCandles, 120, { interval: analysisTimeframe });
      levels.supports.slice(0, 3).forEach((level, index) => addReference(level.price, `S${index + 1}`, '#24a884', 1));
      levels.resistances.slice(0, 3).forEach((level, index) => addReference(level.price, `R${index + 1}`, '#e35d6a', 1));
    }
    if (underlyingSetup?.setupDirection) {
      addReference(underlyingSetup.entry, 'Entry trigger', '#f0b44d', 2, 2);
      addReference(underlyingSetup.stop, 'Stop', '#e35d6a');
      addReference(underlyingSetup.target1, 'Target 1', '#24a884');
      addReference(underlyingSetup.target2, 'Target 2', '#24a884');
    }
    chart.timeScale().fitContent();
    const resizeObserver = new ResizeObserver((entries) => {
      const { width, height } = entries[0]?.contentRect || {};
      if (width > 0 && height > 0) chart.applyOptions({ width, height });
    });
    resizeObserver.observe(container);
    return () => {
      resizeObserver.disconnect();
      chart.remove();
    };
  }, [underlyingCandles, underlyingSetup, analysisTimeframe, showVolume, showEMA, showVWAP, showRSI, showSR]);

  useEffect(() => {
    if (!generatedUrl) return undefined;
    const controller = new AbortController();
    let contract;
    try {
      contract = parseGrowwOptionUrl(generatedUrl);
    } catch {
      return undefined;
    }

    fetchGrowwOptionQuote(contract, {
      signal: controller.signal,
      force: quoteRefreshKey > 0,
      baseUrl: yahooApiBaseUrl,
    })
      .then((quote) => setOptionQuote({ url: generatedUrl, quote }))
      .catch((quoteError) => {
        if (!controller.signal.aborted) {
          setOptionQuote({ url: generatedUrl, error: quoteError.message || 'Unable to load the Groww option quote.' });
        }
      });
    return () => controller.abort();
  }, [generatedUrl, quoteRefreshKey, yahooApiBaseUrl]);

  function saveConfirmedOptionEntry(contract, setup, underlyingPrice, candleDate, options = {}) {
    const reportIndex = OPTION_INDICES.find((index) => index.id === contract.indexId) || selectedIndex;
    let activeContractMatches = false;
    try {
      activeContractMatches = parseGrowwOptionUrl(generatedUrl).symbol === contract.symbol;
    } catch {
      activeContractMatches = false;
    }
    const manualPremium = activeContractMatches && activePremiumOverride !== null &&
      Number.isFinite(Number(activePremiumOverride))
      ? Number(activePremiumOverride)
      : null;
    const quotedPremium = activeContractMatches && Number.isFinite(activeOptionQuote?.quote?.ltp)
      ? activeOptionQuote.quote.ltp
      : null;
    const observedPremium = manualPremium ?? quotedPremium;
    const observedVolatility = observedPremium > 0
      ? estimateImpliedVolatility({
        optionType: contract.optionType,
        strike: contract.strike,
        underlyingPrice,
        marketPremium: observedPremium,
        expiryDate: contract.expiryDate,
      })
      : null;
    const volatilityPercent = observedVolatility ?? (
      Number.isFinite(premiumVolatilityValue) && premiumVolatilityValue > 0
        ? premiumVolatilityValue
        : 15
    );
    const estimatePremiumAt = (targetUnderlying) => {
      if (!Number.isFinite(targetUnderlying)) return null;
      try {
        return estimateOptionPremium({
          optionType: contract.optionType,
          strike: contract.strike,
          underlyingPrice,
          targetUnderlying,
          expiryDate: contract.expiryDate,
          volatilityPercent,
        }).targetPremium;
      } catch {
        return null;
      }
    };
    const report = createOptionEntryReport({
      contract,
      indexName: reportIndex.name,
      setup,
      underlyingPrice,
      timeframe: analysisTimeframe,
      candleDate,
      premiumEntry: observedPremium ?? estimatePremiumAt(setup.entry),
      premiumEntrySource: manualPremium !== null
        ? 'Manual premium'
        : quotedPremium !== null
          ? 'Groww delayed quote'
          : `Model estimate (${volatilityPercent}% IV)`,
      premiumTarget1: estimatePremiumAt(setup.target1),
      premiumTarget2: estimatePremiumAt(setup.target2),
    });
    const nextReports = addOptionEntryReport(entryReportsRef.current, report);
    if (nextReports === entryReportsRef.current) {
      if (!options.silentDuplicate) {
        setReportMessage(`This ${contract.symbol} confirmation is already in the report.`);
      }
      return;
    }

    if (!persistOptionEntryReports(nextReports)) return;
    setReportMessage(`Saved confirmed entry for ${contract.symbol}.`);
  }

  const persistOptionEntryReports = useCallback((nextReports) => {
    try {
      window.localStorage.setItem(reportStorageKey, JSON.stringify(nextReports));
    } catch (saveError) {
      console.error('Unable to save confirmed option entry report.', saveError);
      setEntryReportState((current) => ({
        ...current,
        error: `Unable to update confirmed option entry reports: ${saveError.message || 'storage is unavailable.'}`,
      }));
      return false;
    }

    entryReportsRef.current = nextReports;
    setEntryReportState({ reports: nextReports, error: '' });
    return true;
  }, [reportStorageKey]);

  function downloadOptionEntryReports() {
    try {
      const blob = new Blob(
        [serializeOptionEntryReports(entryReportState.reports)],
        { type: 'application/json;charset=utf-8' },
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `confirmed-option-entry-reports-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (downloadError) {
      console.error('Unable to export confirmed option entry reports.', downloadError);
      setEntryReportState((current) => ({
        ...current,
        error: `Unable to export option entry reports: ${downloadError.message || 'download failed.'}`,
      }));
    }
  }

  function downloadOptionEntryReportsCsv() {
    try {
      const blob = new Blob(
        [serializeOptionEntryReportsCsv(entryReportState.reports)],
        { type: 'text/csv;charset=utf-8' },
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `confirmed-option-entry-reports-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (downloadError) {
      console.error('Unable to export confirmed option entry CSV.', downloadError);
      setEntryReportState((current) => ({
        ...current,
        error: `Unable to export option entry CSV: ${downloadError.message || 'download failed.'}`,
      }));
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    async function checkSelectedIndexTargets() {
      if (controller.signal.aborted || checkingOptionReportsRef.current) return;
      checkingOptionReportsRef.current = true;
      const reports = entryReportsRef.current.filter((report) => (
        report.indexId === selectedIndex.id &&
        getOptionExpiryStatus(report.expiryDate) !== 'expired' &&
        ((!report.premiumTarget1HitAt && Number.isFinite(report.premiumTarget1)) ||
          (!report.premiumTarget2HitAt && Number.isFinite(report.premiumTarget2)))
      ));

      try {
        await Promise.all(reports.map(async (report) => {
          try {
            const quote = await fetchGrowwOptionQuote({
              symbol: report.contractSymbol,
              indexId: report.indexId,
            }, {
              signal: controller.signal,
              force: true,
              baseUrl: yahooApiBaseUrl,
            });
            if (controller.signal.aborted) return;
            const checkedAt = new Date(quote.timestamp || Date.now()).toISOString();
            const nextReports = updateOptionEntryReportQuote(
              entryReportsRef.current,
              report.id,
              quote.ltp,
              checkedAt,
            );
            if (nextReports !== entryReportsRef.current && persistOptionEntryReports(nextReports)) {
              setReportMessage(`Premium target reached for ${report.contractSymbol}.`);
            }
          } catch {
            if (controller.signal.aborted) return;
          }
        }));
      } finally {
        checkingOptionReportsRef.current = false;
      }
    }

    void checkSelectedIndexTargets();
    const timer = window.setInterval(checkSelectedIndexTargets, 30_000);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [selectedIndex.id, yahooApiBaseUrl, reportStorageKey, persistOptionEntryReports]);

  async function analyzeContract(url) {
    setLoading(true);
    setError('');
    setAnalysis(null);
    try {
      let contract = parseGrowwOptionUrl(url);
      onEntryStatus?.({ contract, status: 'Analyzing', timeframe: analysisTimeframe });
      onSelectIndex(contract.indexId);
      if (getOptionExpiryStatus(contract.expiryDate) === 'expired') {
        setAnalysis({ contract, expired: true });
        onEntryStatus?.({ contract, status: 'Expired', timeframe: analysisTimeframe });
        return;
      }

      const selectedTimeframe = OPTION_TIMEFRAMES[analysisTimeframe];
      const params = new URLSearchParams({
        interval: selectedTimeframe.interval,
        range: selectedTimeframe.range,
        events: 'div,splits',
      });
      const data = await fetchYahooJson(
        `/api/yahoo/v8/finance/chart/${encodeURIComponent(contract.yahooSymbol)}?${params}`,
        yahooApiBaseUrl,
        { ttl: 30_000 },
      );
      const result = data.chart?.result?.[0];
      const candles = getClosedCandles(parseYahooCandles(result), result, analysisTimeframe);
      if (data.chart?.error || !candles.length) {
        throw new Error(data.chart?.error?.description || `No completed ${selectedTimeframe.label} index candles were returned.`);
      }
      const trend = getTrend(candles);
      const detectedOptionType = trend === 'Bullish' ? 'CE' : trend === 'Bearish' ? 'PE' : null;
      if (autoDirection && detectedOptionType && detectedOptionType !== contract.optionType) {
        contract = { ...contract, optionType: detectedOptionType };
        contract.symbol = contract.symbol.replace(/(CE|PE)$/, detectedOptionType);
        setOptionType(detectedOptionType);
        setExpiryDate(contract.expiryDate);
        setStrike(String(contract.strike));
        setContractUrlInput(buildGrowwOptionUrl({
          indexId: contract.indexId,
          expiryDate: contract.expiryDate,
          strike: contract.strike,
          optionType: detectedOptionType,
        }));
      }
      const setup = buildOptionsTechnicalSetup(candles, contract.optionType, { interval: analysisTimeframe });
      const metaPrice = Number(result?.meta?.regularMarketPrice);
      const candlePrice = candles.at(-1).close;
      const underlyingPrice = Number.isFinite(metaPrice) && metaPrice > 0 ? metaPrice : candlePrice;
      const timeZone = result.meta?.exchangeTimezoneName || 'Asia/Kolkata';
      const candleDate = formatCandleDate(candles.at(-1).time, timeZone, analysisTimeframe);
      onEntryStatus?.({
        contract,
        status: setup.signalStatus,
        setupDirection: setup.setupDirection,
        timeframe: analysisTimeframe,
        candleTime: setup.candleTime,
        setup,
      });
      if (setup.signalStatus === 'Confirmed') {
        saveConfirmedOptionEntry(contract, setup, underlyingPrice, candleDate);
      }
      setCurrentSpot({
        price: underlyingPrice,
        source: Number.isFinite(metaPrice) && metaPrice > 0
          ? 'Yahoo Finance index quote'
          : `Last available ${selectedTimeframe.label.toLowerCase()} candle`,
      });
      setAnalysis({
        contract,
        setup,
        expired: false,
        underlyingPrice,
        candleDate,
        timeframe: selectedTimeframe.label,
      });
    } catch (analysisError) {
      setError(analysisError.message || 'Unable to analyze this option contract.');
    } finally {
      setLoading(false);
    }
  }

  async function analyzeOption(event) {
    event.preventDefault();
    if (!generatedUrl) {
      setError(builderError);
      return;
    }
    await analyzeContract(generatedUrl);
  }

  async function runOptionBacktest() {
    setBacktestLoading(true);
    setBacktestError('');
    setBacktestResult(null);
    try {
      const selectedTimeframe = OPTION_TIMEFRAMES[analysisTimeframe];
      const params = new URLSearchParams({
        interval: selectedTimeframe.interval,
        range: selectedTimeframe.range,
        events: 'div,splits',
      });
      const data = await fetchYahooJson(
        `/api/yahoo/v8/finance/chart/${encodeURIComponent(selectedIndex.yahooSymbol)}?${params}`,
        yahooApiBaseUrl,
        { ttl: 30_000 },
      );
      const result = data.chart?.result?.[0];
      const candles = getClosedCandles(parseYahooCandles(result), result, analysisTimeframe);
      if (data.chart?.error || candles.length < 24) {
        throw new Error(data.chart?.error?.description || `At least 24 completed ${selectedTimeframe.label} candles are required for a backtest.`);
      }
      setBacktestResult({
        ...backtestSignals(candles, {
          interval: analysisTimeframe,
          strategy: backtestStrategy,
          timeZone: result?.meta?.exchangeTimezoneName || 'Asia/Kolkata',
        }),
        timeframe: selectedTimeframe.label,
        strategy: backtestStrategy,
        timeZone: result?.meta?.exchangeTimezoneName || 'Asia/Kolkata',
      });
    } catch (backtestError) {
      setBacktestError(backtestError.message || 'Unable to backtest the selected index.');
    } finally {
      setBacktestLoading(false);
    }
  }

  function loadContractFromUrl() {
    setError('');
    try {
      const contract = parseGrowwOptionUrl(contractUrlInput);
      onSelectIndex(contract.indexId);
      setExpiryDate(contract.expiryDate);
      setStrike(String(contract.strike));
      setOptionType(contract.optionType);
      setAutoDirection(false);
      setPremiumOverride(null);
      setAnalysis(null);
    } catch (urlError) {
      setError(urlError.message || 'Enter a supported Groww option contract URL.');
    }
  }

  function handleIndexSelect(indexId) {
    const index = OPTION_INDICES.find((item) => item.id === indexId);
    if (!index || index.id === selectedIndex.id) return;
    setExpiryDate(getNextScheduledExpiryDate(index.id));
    setStrike('');
    setOptionType('CE');
    setAutoDirection(true);
    setContractUrlInput('');
    setPremiumOverride(null);
    setOptionQuote(null);
    setLotCount('1');
    setAnalysis(null);
    setError('');
    setBacktestResult(null);
    setBacktestError('');
    setCurrentSpot(null);
    setSpotError('');
    setSpotLoading(true);
    onSelectIndex(index.id);
  }

  const strikeStep = getOptionStrikeStep(selectedIndex.id);
  const upcomingExpiries = getUpcomingScheduledExpiryDates(selectedIndex.id, selectedIndex.id === 'nifty' ? 4 : 3);
  const atmStrike = Number.isFinite(currentSpot?.price)
    ? Math.round(currentSpot.price / strikeStep) * strikeStep
    : null;

  function adjustStrike(delta) {
    const base = Number.isFinite(Number(strike)) && Number(strike) > 0
      ? Number(strike)
      : (atmStrike || strikeStep);
    const next = Math.max(1000, Math.min(200000, Math.round((base + delta) / strikeStep) * strikeStep));
    setStrike(String(next));
  }

  async function toggleUnderlyingChartFullscreen() {
    try {
      if (document.fullscreenElement === underlyingChartFrameRef.current) {
        await document.exitFullscreen();
      } else {
        await underlyingChartFrameRef.current?.requestFullscreen();
      }
    } catch (fullscreenError) {
      setError(fullscreenError.message || 'Unable to open the underlying chart fullscreen.');
    }
  }

  function getExpiryContractUrl(expiry, type) {
    if (!atmStrike) return `https://groww.in/options/nifty?expiry=${expiry}`;
    try {
      return buildGrowwOptionUrl({ indexId: 'nifty', expiryDate: expiry, strike: atmStrike, optionType: type });
    } catch {
      return `https://groww.in/options/nifty?expiry=${expiry}`;
    }
  }

  const activeOptionQuote = optionQuote?.url === generatedUrl ? optionQuote : null;
  const activePremiumOverride = premiumOverride?.url === generatedUrl ? premiumOverride.value : null;
  const premiumInputValue = activePremiumOverride ?? (
    Number.isFinite(activeOptionQuote?.quote?.ltp) ? String(activeOptionQuote.quote.ltp) : ''
  );
  const premiumValue = premiumInputValue.trim() === '' ? NaN : Number(premiumInputValue);
  const lotCountValue = Number(lotCount);
  const lotSize = Number.isInteger(activeOptionQuote?.quote?.lotSize) && activeOptionQuote.quote.lotSize > 0
    ? activeOptionQuote.quote.lotSize
    : getOptionLotSize(selectedIndex.id);
  const quantityValue = lotCountValue * lotSize;
  const hasOptionInputs = Number.isFinite(premiumValue) && premiumValue >= 0 &&
    Number.isInteger(lotCountValue) && lotCountValue >= 1 && lotCountValue <= 10;
  const scenarioLevels = analysis?.setup && currentSpot?.price
    ? [
      { label: 'Current index value', underlying: currentSpot.price },
      { label: 'Technical entry trigger', underlying: analysis.setup.entry },
      { label: 'Index stop reference', underlying: analysis.setup.stop },
      { label: 'Index target 1', underlying: analysis.setup.target1 },
      { label: 'Index target 2', underlying: analysis.setup.target2 },
    ]
    : [];
  const premiumMoveValue = Number(premiumMovePoints);
  const premiumVolatilityValue = Number(premiumVolatility);
  const impliedVolatility = analysis && !analysis.expired && Number.isFinite(premiumValue) && premiumValue > 0
    ? estimateImpliedVolatility({
      optionType: analysis.contract.optionType,
      strike: analysis.contract.strike,
      underlyingPrice: analysis.underlyingPrice,
      marketPremium: premiumValue,
      expiryDate: analysis.contract.expiryDate,
    })
    : null;
  const optionGreeks = analysis && !analysis.expired
    ? calculateOptionGreeks({
      optionType: analysis.contract.optionType,
      strike: analysis.contract.strike,
      underlyingPrice: analysis.underlyingPrice,
      expiryDate: analysis.contract.expiryDate,
      volatilityPercent: Number.isFinite(premiumVolatilityValue) && premiumVolatilityValue > 0
        ? premiumVolatilityValue
        : (impliedVolatility ?? 15),
    })
    : null;
  const preExpiryScenario = analysis && !analysis.expired && Number.isFinite(premiumValue) && premiumValue >= 0 &&
    Number.isFinite(premiumMoveValue) && Number.isFinite(premiumVolatilityValue) && premiumVolatilityValue > 0
    ? (() => {
      try {
        const targetUnderlying = analysis.underlyingPrice
          + (analysis.contract.optionType === 'CE' ? premiumMoveValue : -premiumMoveValue);
        const estimate = estimateOptionPremium({
          optionType: analysis.contract.optionType,
          strike: analysis.contract.strike,
          underlyingPrice: analysis.underlyingPrice,
          targetUnderlying,
          expiryDate: analysis.contract.expiryDate,
          volatilityPercent: premiumVolatilityValue,
        });
        const stopEstimate = estimateOptionPremium({
          optionType: analysis.contract.optionType,
          strike: analysis.contract.strike,
          underlyingPrice: analysis.underlyingPrice,
          targetUnderlying: analysis.setup.stop,
          expiryDate: analysis.contract.expiryDate,
          volatilityPercent: premiumVolatilityValue,
        });
        return { targetUnderlying, estimate, stopEstimate };
      } catch {
        return null;
      }
    })()
    : null;
  const quoteImpliedVolatility = currentSpot?.price && Number.isFinite(Number(strike)) && Number.isFinite(premiumValue) && premiumValue > 0
    ? estimateImpliedVolatility({
      optionType,
      strike: Number(strike),
      underlyingPrice: currentSpot.price,
      marketPremium: premiumValue,
      expiryDate,
    })
    : null;
  const premiumEstimateVolatility = quoteImpliedVolatility ?? premiumVolatilityValue;
  const premiumEstimateSource = quoteImpliedVolatility !== null ? 'Groww quote-implied IV' : 'assumed IV';
  const optionPremiumEstimates = underlyingSetup?.optionType && Number.isFinite(currentSpot?.price) &&
    Number.isFinite(Number(strike)) && Number.isFinite(premiumEstimateVolatility) && premiumEstimateVolatility > 0
    ? (() => {
      try {
        const modelCurrentPremium = estimateOptionPremium({
          optionType,
          strike: Number(strike),
          underlyingPrice: currentSpot.price,
          targetUnderlying: currentSpot.price,
          expiryDate,
          volatilityPercent: premiumEstimateVolatility,
        }).currentPremium;
        const currentPremiumSource = Number.isFinite(premiumValue) && premiumValue > 0
          ? activePremiumOverride !== null ? 'manual premium' : 'Groww delayed quote'
          : 'model estimate';
        return [
          {
            label: 'Current premium',
            underlying: currentSpot.price,
            premium: Number.isFinite(premiumValue) && premiumValue > 0 ? premiumValue : modelCurrentPremium,
            premiumSource: currentPremiumSource,
          },
          { label: 'Entry trigger', underlying: underlyingSetup.entry },
          { label: 'Stop', underlying: underlyingSetup.stop },
          { label: 'Target 1', underlying: underlyingSetup.target1 },
          { label: 'Target 2', underlying: underlyingSetup.target2 },
        ].filter((level) => Number.isFinite(level.underlying)).map((level) => ({
          ...level,
          premium: estimateOptionPremium({
            optionType,
            strike: Number(strike),
            underlyingPrice: currentSpot.price,
            targetUnderlying: level.underlying,
            expiryDate,
            volatilityPercent: premiumEstimateVolatility,
          }).targetPremium,
        }));
      } catch {
        return null;
      }
    })()
    : null;
  const entryPremiumEstimate = optionPremiumEstimates?.find((estimate) => estimate.label === 'Entry trigger');
  const oneLotSummary = entryPremiumEstimate && Number.isFinite(lotSize) && lotSize > 0
    ? [
      {
        label: 'Entry cost · 1 lot',
        amount: entryPremiumEstimate.premium * lotSize,
        kind: 'cost',
      },
      ...optionPremiumEstimates
        .filter((estimate) => ['Stop', 'Target 1', 'Target 2'].includes(estimate.label))
        .map((estimate) => ({
          label: `${estimate.label} P/L · 1 lot`,
          amount: (estimate.premium - entryPremiumEstimate.premium) * lotSize,
          kind: estimate.label === 'Stop' ? 'risk' : 'return',
        })),
      {
        label: 'Maximum premium loss · 1 lot',
        amount: entryPremiumEstimate.premium * lotSize,
        kind: 'max-risk',
      },
    ]
    : null;

  const saveUnderlyingSignalReport = useEffectEvent(() => {
    if (underlyingSetup?.signalStatus !== 'Confirmed' || !underlyingSetup.optionType ||
        !Number.isFinite(currentSpot?.price)) return;
    try {
      const reportExpiry = getOptionExpiryStatus(expiryDate) === 'expired'
        ? getNextScheduledExpiryDate(selectedIndex.id)
        : expiryDate;
      const step = getOptionStrikeStep(selectedIndex.id);
      const reportStrike = Number.isFinite(Number(strike)) && Number(strike) > 0
        ? Number(strike)
        : Math.round(currentSpot.price / step) * step;
      const url = buildGrowwOptionUrl({
        indexId: selectedIndex.id,
        expiryDate: reportExpiry,
        strike: reportStrike,
        optionType: underlyingSetup.optionType,
      });
      const contract = parseGrowwOptionUrl(url);
      const candleDate = formatCandleDate(underlyingSetup.candleTime, 'Asia/Kolkata', analysisTimeframe);
      saveConfirmedOptionEntry(contract, underlyingSetup, currentSpot.price, candleDate, { silentDuplicate: true });
    } catch (saveError) {
      console.warn('Unable to add the selected-index confirmation to the option report.', saveError);
    }
  });

  useEffect(() => {
    const timer = window.setTimeout(saveUnderlyingSignalReport, 0);
    return () => window.clearTimeout(timer);
  }, [underlyingSetup, currentSpot, selectedIndex.id, expiryDate, strike, analysisTimeframe]);

  return (
    <section id="panel-options" aria-labelledby="tab-options" className="scanner-panel options-panel" role="tabpanel">
      <div className="scanner-heading">
        <div>
          <h2>Indian index options</h2>
          <p>Start with the NIFTY underlying trend, then compare weekly calls and puts before opening a contract.</p>
        </div>
      </div>
      <div className="index-option-grid">
        {OPTION_INDICES.map((index) => (
          <button
            type="button"
            key={index.id}
            className={selectedIndexId === index.id ? 'index-option-card selected' : 'index-option-card'}
            onClick={() => handleIndexSelect(index.id)}
            aria-pressed={selectedIndexId === index.id}
          >
            <strong>{index.name}</strong>
            <span>{index.exchange} · {index.symbol}</span>
          </button>
        ))}
      </div>
      <section className="nifty-options-overview" aria-labelledby="nifty-options-chart-title">
        <div className="nifty-chart-fullscreen-frame" ref={underlyingChartFrameRef}>
        <div className="nifty-options-heading">
          <div>
            <h3 id="nifty-options-chart-title">{selectedIndex.name} underlying · {OPTION_TIMEFRAMES[analysisTimeframe].label} chart</h3>
            <p>{currentSpot ? `${formatPrice(currentSpot.price)} · ${currentSpot.source}` : 'Loading underlying index data…'}</p>
            {quoteUpdatedAt && <small className="nifty-quote-refresh-note">
              Selected index signal checks every 30 seconds while this view is active · updated {new Intl.DateTimeFormat('en-IN', {
                hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Kolkata',
              }).format(quoteUpdatedAt)} IST
            </small>}
          </div>
          <div className="nifty-chart-heading-actions">
            <span className="nifty-timeframe-badge">{OPTION_TIMEFRAMES[analysisTimeframe].label}</span>
            <button
              type="button"
              className="nifty-fullscreen-button"
              onClick={toggleUnderlyingChartFullscreen}
              aria-pressed={chartFullscreen}
            >
              {chartFullscreen ? 'Exit fullscreen' : 'Fullscreen chart'}
            </button>
          </div>
        </div>
        <div className="nifty-chart-controls">
          <div className="nifty-timeframe-control" role="group" aria-label="Underlying chart timeframe">
            {Object.entries(OPTION_TIMEFRAMES).map(([timeframe, details]) => (
              <button
                type="button"
                key={timeframe}
                className={analysisTimeframe === timeframe ? 'selected' : ''}
                aria-pressed={analysisTimeframe === timeframe}
                onClick={() => setAnalysisTimeframe(timeframe)}
              >
                {details.label}
              </button>
            ))}
          </div>
          <div className="nifty-indicator-control" role="group" aria-label="Chart indicators">
            <label><input type="checkbox" checked={showEMA} onChange={(event) => setShowEMA(event.target.checked)} /> EMA 9/21</label>
            <label><input type="checkbox" checked={showVWAP} onChange={(event) => setShowVWAP(event.target.checked)} /> VWAP</label>
            <label><input type="checkbox" checked={showVolume} onChange={(event) => setShowVolume(event.target.checked)} /> Volume</label>
            <label><input type="checkbox" checked={showRSI} onChange={(event) => setShowRSI(event.target.checked)} /> RSI 14</label>
            <label><input type="checkbox" checked={showSR} onChange={(event) => setShowSR(event.target.checked)} /> S/R levels</label>
          </div>
        </div>
        {spotLoading && <p className="subtle-note" role="status">Loading completed {OPTION_TIMEFRAMES[analysisTimeframe].label} candles…</p>}
        {spotError && <p className="options-error" role="alert">{spotError}</p>}
        {underlyingCandles.length > 0 && (
          <div
            className="nifty-options-chart"
            ref={underlyingChartContainerRef}
            role="img"
            aria-label={`${selectedIndex.name} ${OPTION_TIMEFRAMES[analysisTimeframe].label} chart with configurable indicators`}
          />
        )}
        {underlyingSetup && (
          <>
            <div className="nifty-options-signal" aria-live="polite">
              <div>
                <span>Trend bias</span>
                <strong>{underlyingSetup.optionType ? `${underlyingSetup.trend} · ${underlyingSetup.optionType}` : 'Sideways · no directional bias'}</strong>
              </div>
              <div>
                <span>Entry status</span>
                <strong>{underlyingSetup.signalStatus}</strong>
              </div>
              <div>
                <span>Breakout trigger</span>
                <strong>{Number.isFinite(underlyingSetup.entry)
                  ? `${underlyingSetup.setupDirection === 'Long' ? 'Above' : 'Below'} ${formatPrice(underlyingSetup.entry)}`
                  : 'Wait for a directional setup'}</strong>
              </div>
              <div><span>Stop reference</span><strong>{formatPrice(underlyingSetup.stop)}</strong></div>
              <div><span>Stop risk · index points</span><strong>{formatPrice(underlyingSetup.stopDistance)}</strong></div>
              <div><span>Target 1 reference</span><strong>{formatPrice(underlyingSetup.target1)}</strong></div>
              <div><span>Target 2 reference</span><strong>{formatPrice(underlyingSetup.target2)}</strong></div>
              <div><span>Reward / risk · T1 / T2</span><strong>{formatRewardRisk(underlyingSetup.entry, underlyingSetup.stop, underlyingSetup.target1)} / {formatRewardRisk(underlyingSetup.entry, underlyingSetup.stop, underlyingSetup.target2)}</strong></div>
              <div><span>Stop method</span><strong>{underlyingSetup.stopMethod || '—'}</strong></div>
            </div>
            <div className="nifty-options-indicators">
              <div><span>EMA 9</span><strong>{formatPrice(underlyingSetup.ema9)}</strong></div>
              <div><span>EMA 21</span><strong>{formatPrice(underlyingSetup.ema21)}</strong></div>
              <div><span>Session VWAP</span><strong>{underlyingSetup.vwapAvailable ? formatPrice(underlyingSetup.vwap) : 'Unavailable in feed'}</strong></div>
              <div><span>RSI 14</span><strong>{Number.isFinite(underlyingSetup.rsi) ? underlyingSetup.rsi.toFixed(1) : '—'}</strong></div>
            </div>
            <p className="subtle-note">
              Strategy: {underlyingSetup.strategy}. A direction is confirmed only when the completed candle breaks the prior candle and RSI supports the move{underlyingSetup.vwapAvailable ? ' with price on the correct side of VWAP' : ''}. This is a chart filter, not a profit guarantee.
            </p>
            <p className="nifty-level-explanation">
              These references are NIFTY index points, not option-premium targets. The entry is the prior completed candle high for CE or low for PE. The stop uses nearby support/resistance when its distance is reasonable, otherwise a 1.5 ATR fallback; Target 1 uses the next opposing level at or beyond 1R, and Target 2 at or beyond 2R. Option premiums can move differently because of volatility and time decay.
            </p>
          </>
        )}
        </div>
        {optionPremiumEstimates?.length > 0 && (
          <div className="nifty-premium-estimates" aria-live="polite">
            <div className="nifty-expiry-heading">
              <h4>Indicative {optionType} premium levels · {formatExpiry(expiryDate)} · {formatPrice(Number(strike))}</h4>
              <span>{premiumEstimateSource}: {premiumEstimateVolatility.toFixed(1)}%</span>
            </div>
            <div className="nifty-premium-estimate-grid">
              {optionPremiumEstimates.map((estimate) => (
                <div key={estimate.label}>
                  <span>
                    {estimate.label} · NIFTY {formatPrice(estimate.underlying)}
                    {estimate.premiumSource ? ` · ${estimate.premiumSource}` : ''}
                  </span>
                  <strong>₹{formatPrice(estimate.premium)}</strong>
                </div>
              ))}
            </div>
            {oneLotSummary && (
              <div className="nifty-one-lot-summary">
                <h5>Estimated one-lot cost and P/L · {lotSize} units</h5>
                <div className="nifty-one-lot-grid">
                  {oneLotSummary.map((item) => (
                    <div className={`nifty-one-lot-item ${item.kind === 'cost' || item.kind === 'max-risk' ? item.kind : item.amount < 0 ? 'loss' : 'profit'}`} key={item.label}>
                      <span>{item.label}</span>
                      <strong>
                        {item.kind === 'cost' || item.kind === 'max-risk'
                          ? `₹${formatPrice(item.amount)}`
                          : `${item.amount < 0 ? '−' : '+'}₹${formatPrice(Math.abs(item.amount))}`}
                      </strong>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <p className="subtle-note">Model estimates, not live option quotes. They use current spot, selected strike and expiry, and the indicated volatility; actual premiums vary with IV, spreads, and time decay.</p>
            <p className="subtle-note">One-lot P/L is estimated premium change × {lotSize} units; maximum premium loss assumes the option expires worthless. Brokerage, taxes, and slippage are not included.</p>
          </div>
        )}
        {selectedIndex.id === 'nifty' && (
          <div className="nifty-expiry-table-wrap">
            <div className="nifty-expiry-heading">
              <h4>NIFTY weekly options · ATM {atmStrike ? formatPrice(atmStrike) : '—'}</h4>
              <span>Trend bias: {underlyingSetup?.optionType || 'Neutral'}</span>
            </div>
            <div className="nifty-expiry-table-scroll">
              <table className="nifty-expiry-table">
                <thead>
                  <tr><th scope="col">Expiry</th><th scope="col">Call</th><th scope="col">Put</th></tr>
                </thead>
                <tbody>
                  {upcomingExpiries.map((date) => (
                    <tr key={date}>
                      <th scope="row">{formatExpiry(date)}</th>
                      <td><a href={getExpiryContractUrl(date, 'CE')} target="_blank" rel="noreferrer">CE · {atmStrike ? formatPrice(atmStrike) : 'Open chain'}</a></td>
                      <td><a href={getExpiryContractUrl(date, 'PE')} target="_blank" rel="noreferrer">PE · {atmStrike ? formatPrice(atmStrike) : 'Open chain'}</a></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="subtle-note">Weekly expiries follow the current Tuesday schedule. Exchange holidays can shift expiry; confirm the listed date and available strikes on Groww before placing an order.</p>
          </div>
        )}
      </section>
      <div className="option-chain-info">
        <h3>{selectedIndex.name} option chain</h3>
        <p>Open the Groww chain to choose an available expiry and strike. Enter those values below; CE or PE can be selected automatically from the trend or overridden manually.</p>
        <a className="scan-button option-chain-link" href={`https://groww.in/options/${selectedIndex.id === 'sensex' ? 'sp-bse-sensex' : selectedIndex.id === 'banknifty' ? 'nifty-bank' : 'nifty'}`} target="_blank" rel="noreferrer">
          Open Groww {selectedIndex.name} option chain
        </a>
        <p className="subtle-note">Current index value: {spotLoading ? 'loading…' : currentSpot ? `${formatPrice(currentSpot.price)} (${currentSpot.source})` : 'unavailable'}.</p>
        {spotError && <p className="options-error" role="status">{spotError}</p>}
        <p className="subtle-note">The contract builder defaults to the next scheduled expiry and the nearest standard strike. Confirm contract availability and holiday-adjusted dates on Groww.</p>
      </div>

      <form className="option-analysis-form" onSubmit={analyzeOption}>
        <h3>Contract details (optional)</h3>
        <p className="subtle-note">The chart setup and one-lot estimates above are automatic. Use this action to load detailed contract analysis, including Greeks and expiry scenarios.</p>
        <div className="option-contract-import">
          <label>
            Or paste an existing Groww contract URL
            <input
              type="url"
              value={contractUrlInput}
              onChange={(event) => setContractUrlInput(event.target.value)}
              placeholder="https://groww.in/options/nifty-bank/BANKNIFTY24NOV63100CE"
            />
          </label>
          <button type="button" className="option-quote-refresh" disabled={!contractUrlInput.trim()} onClick={loadContractFromUrl}>
            Load contract from URL
          </button>
        </div>
        <div className="option-builder-fields">
          <label>
            Expiry
            <input type="date" value={expiryDate} onChange={(event) => setExpiryDate(event.target.value)} required />
            <div className="option-quick-pills" role="group" aria-label={selectedIndex.id === 'nifty' ? 'Quick NIFTY weekly expiries' : 'Quick monthly expiries'}>
              {upcomingExpiries.map((date) => (
                <button
                  type="button"
                  key={date}
                  className={expiryDate === date ? 'option-quick-pill selected' : 'option-quick-pill'}
                  onClick={() => setExpiryDate(date)}
                >
                  {formatExpiry(date)}
                </button>
              ))}
            </div>
          </label>
          <label>
            Strike
            <div className="option-strike-control">
              <button
                type="button"
                className="option-step-button"
                onClick={() => adjustStrike(-strikeStep)}
                aria-label={`Decrease strike by ${strikeStep}`}
              >
                −{strikeStep}
              </button>
              <input
                type="number"
                inputMode="numeric"
                min="1000"
                max="200000"
                step={strikeStep}
                value={strike}
                onChange={(event) => setStrike(event.target.value)}
                required
              />
              <button
                type="button"
                className="option-step-button"
                onClick={() => adjustStrike(strikeStep)}
                aria-label={`Increase strike by ${strikeStep}`}
              >
                +{strikeStep}
              </button>
            </div>
            {atmStrike !== null && (
              <div className="option-quick-pills">
                <button
                  type="button"
                  className={Number(strike) === atmStrike ? 'option-quick-pill selected' : 'option-quick-pill'}
                  onClick={() => setStrike(String(atmStrike))}
                >
                  ATM ({formatPrice(atmStrike)})
                </button>
              </div>
            )}
          </label>
        </div>
        <fieldset className="option-type-selector">
          <legend>Option type</legend>
          <label className="option-auto-direction">
            <input
              type="checkbox"
              checked={autoDirection}
              onChange={(event) => setAutoDirection(event.target.checked)}
            />
            Auto-select CE/PE from trend
          </label>
          {['CE', 'PE'].map((type) => (
            <button
              type="button"
              key={type}
              className={optionType === type ? 'selected' : ''}
              aria-pressed={optionType === type}
              onClick={() => {
                setOptionType(type);
                setAutoDirection(false);
              }}
            >
              {type === 'CE' ? 'Call (CE)' : 'Put (PE)'}
            </button>
          ))}
        </fieldset>
        <p className="subtle-note">Underlying chart, technical references, and contract analysis use the selected {OPTION_TIMEFRAMES[analysisTimeframe].label} timeframe.</p>
        <label>
          Generated Groww contract URL
          <input type="url" value={generatedUrl} readOnly aria-describedby="option-url-help" />
        </label>
        <p id="option-url-help" className="subtle-note">Selecting CE or PE updates the URL using the index, expiry, and strike above.</p>
        <div className="option-builder-fields">
          <label>
            Groww option premium (₹ per unit)
            <input
              type="number"
              min="0"
              step="0.05"
              value={premiumInputValue}
              onChange={(event) => setPremiumOverride({ url: generatedUrl, value: event.target.value })}
              placeholder={activeOptionQuote?.error || 'Loading Groww quote…'}
            />
          </label>
          <label>
            Lots
            <select value={lotCount} onChange={(event) => setLotCount(event.target.value)}>
              {Array.from({ length: 10 }, (_, index) => index + 1).map((count) => (
                <option value={String(count)} key={count}>{count} {count === 1 ? 'lot' : 'lots'}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="option-quote-status" role="status">
          {activeOptionQuote?.quote
            ? (
              <>
                <span>Groww delayed quote: ₹{formatPrice(activeOptionQuote.quote.ltp)}</span>
                {activeOptionQuote.quote.timestamp && (
                  <span>As of {new Intl.DateTimeFormat('en-IN', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                    timeZone: 'Asia/Kolkata',
                  }).format(new Date(activeOptionQuote.quote.timestamp))} IST</span>
                )}
              </>
            )
            : activeOptionQuote?.error
              ? <span className="options-error">Groww quote unavailable: {activeOptionQuote.error}</span>
              : <span>Loading Groww delayed option quote…</span>}
          {premiumInputValue !== '' && activePremiumOverride !== null && <span>Premium manually overridden.</span>}
          <span>Lot size: {lotSize} units · Quantity: {quantityValue} units · Premium value: {Number.isFinite(premiumValue) ? `₹${formatPrice(premiumValue * quantityValue)}` : '—'}</span>
          <button type="button" className="option-quote-refresh" onClick={() => setQuoteRefreshKey((key) => key + 1)}>
            Refresh Groww quote
          </button>
          {activePremiumOverride !== null && (
            <button type="button" className="option-quote-refresh" onClick={() => setPremiumOverride(null)}>
              Use Groww quote
            </button>
          )}
        </div>
        {generatedUrl && (
          <a className="option-chain-link" href={generatedUrl} target="_blank" rel="noreferrer">
            Open generated contract on Groww
          </a>
        )}
        <button className="scan-button" type="submit" disabled={loading || (spotLoading && !strike)}>
          {loading ? 'Analyzing contract details…' : 'Analyze contract details'}
        </button>
        {builderError && !spotLoading && <p className="options-error" role="status">{builderError}</p>}
        {error && <p className="options-error" role="alert">{error}</p>}
      </form>

      <section className="option-backtest" aria-labelledby="option-backtest-title">
        <h3 id="option-backtest-title">Historical option-direction backtest</h3>
        <p className="subtle-note">
          Runs the selected strategy on historical {selectedIndex.name} candles. The EMA/VWAP/RSI choice matches the chart setup;
          signals use completed candles and simulated entries use the next candle open. Results are index-point proxies, not option-premium or option-P&amp;L data.
        </p>
        <label>
          Backtest strategy
          <select value={backtestStrategy} onChange={(event) => setBacktestStrategy(event.target.value)}>
            <option value="options-trend">EMA 9/21 + VWAP/RSI breakout (chart setup)</option>
            <option value="support-resistance">Support &amp; resistance</option>
            <option value="price-action">FVG &amp; order-block confluence</option>
            <option value="liquidity-sweep">Liquidity sweep + structure shift</option>
          </select>
        </label>
        <button className="scan-button" type="button" onClick={runOptionBacktest} disabled={backtestLoading}>
          {backtestLoading ? 'Backtesting historical candles…' : `Backtest ${selectedIndex.name}`}
        </button>
        {backtestError && <p className="options-error" role="alert">{backtestError}</p>}
        {backtestResult && (
          <div className="option-backtest-result" aria-live="polite">
            <p className="subtle-note">
              {backtestResult.numberOfTrades} trades · {backtestResult.winRate.toFixed(1)}% wins ·
              {' '}{backtestResult.averageR.toFixed(2)} average R · {backtestResult.timeframe}
            </p>
            {backtestResult.trades.length > 0 && (
              <div className="option-scenario-table" role="table" aria-label="Historical underlying backtest trades">
                <div className="option-backtest-row option-backtest-header" role="row">
                  <span role="columnheader">Side</span>
                  {backtestResult.strategy === 'options-trend' && <span role="columnheader">Signal trigger</span>}
                  <span role="columnheader">Entry (next open)</span>
                  <span role="columnheader">Stop</span>
                  <span role="columnheader">Target 1</span>
                  <span role="columnheader">Exit point</span>
                  <span role="columnheader">Underlying points</span>
                </div>
                {backtestResult.trades.map((trade) => (
                  <div className="option-backtest-row" role="row" key={`${trade.entryTime}-${trade.exitTime}`}>
                    <span role="cell">{trade.direction === 'Long' ? 'CE' : 'PE'} · {trade.outcome}</span>
                    {backtestResult.strategy === 'options-trend' && (
                      <span role="cell">{formatPrice(trade.triggerPrice)}</span>
                    )}
                    <span role="cell">{formatCandleDate(trade.entryTime, backtestResult.timeZone, analysisTimeframe)} · {formatPrice(trade.entryPrice)}</span>
                    <span role="cell">{formatPrice(trade.stopPrice)}</span>
                    <span role="cell">{formatPrice(trade.target1Price)}</span>
                    <span role="cell">{formatCandleDate(trade.exitTime, backtestResult.timeZone, analysisTimeframe)} · {formatPrice(trade.exitPrice)}</span>
                    <span role="cell">{trade.underlyingPointsPerUnit < 0 ? '−' : '+'}{formatPrice(Math.abs(trade.underlyingPointsPerUnit))}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {analysis && (
        <section className="option-analysis-result" aria-live="polite">
          <h3>{analysis.contract.symbol}{analysis.expired ? ' · Expired' : ''}</h3>
          <div className="option-analysis-grid">
            <div><span>Contract symbol from URL</span><strong>{analysis.contract.symbol}</strong></div>
            <div><span>Expiry</span><strong>{formatExpiry(analysis.contract.expiryDate)}</strong></div>
            <div><span>Type / strike</span><strong>{analysis.contract.optionType} · {formatPrice(analysis.contract.strike)}</strong></div>
            {!analysis.expired && (
              <>
                <div><span>Underlying index</span><strong>{selectedIndex.name}</strong></div>
                <div><span>Last completed {analysis.timeframe} candle</span><strong>{analysis.candleDate}</strong></div>
                <div><span>Current index value</span><strong>{formatPrice(analysis.underlyingPrice)}</strong></div>
                <div><span>Option premium (Groww delayed)</span><strong>{Number.isFinite(premiumValue) ? `₹${formatPrice(premiumValue)}` : 'Quote unavailable'}</strong></div>
                <div><span>Lots / quantity</span><strong>{lotCountValue} × {lotSize} = {quantityValue} units</strong></div>
                <div><span>Index trend</span><strong>{analysis.setup.trend}</strong></div>
                <div>
                  <span>Technical alignment</span>
                  <strong>{analysis.setup.aligned ? 'Aligned' : 'Not aligned — wait'}</strong>
                </div>
                <div>
                  <span>Chart entry status</span>
                  <strong>{analysis.setup.signalStatus}</strong>
                </div>
                <div>
                  <span>Entry trigger (previous candle · {analysis.timeframe})</span>
                  <strong>{analysis.setup.setupDirection === 'Short' ? 'Below' : 'Above'} {formatPrice(analysis.setup.entry)}</strong>
                </div>
                <div><span>Stop reference (index)</span><strong>{formatPrice(analysis.setup.stop)}</strong></div>
                <div><span>Target 1 reference (index)</span><strong>{formatPrice(analysis.setup.target1)}</strong></div>
                <div><span>Target 2 reference (index)</span><strong>{formatPrice(analysis.setup.target2)}</strong></div>
                {optionGreeks && (
                  <>
                    <div>
                      <span>Delta · Theta (approx.)</span>
                      <strong>{optionGreeks.delta.toFixed(2)} · ₹{optionGreeks.thetaPerDay.toFixed(1)}/day</strong>
                    </div>
                    <div>
                      <span>Implied volatility (from quote)</span>
                      <strong>{impliedVolatility !== null ? `${impliedVolatility.toFixed(1)}%` : '—'}</strong>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
          {!analysis.expired && hasOptionInputs && (
            <div className="option-scenario">
              <h4>Before-expiry premium estimate</h4>
              <p className="subtle-note">
                Enter an index-point move and assumed implied volatility. The estimate uses the Black-Scholes model as an approximation; live premium can differ because of IV, demand, spreads, and time decay.
              </p>
              <div className="option-builder-fields">
                <label>
                  Index move for estimate
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={premiumMovePoints}
                    onChange={(event) => setPremiumMovePoints(event.target.value)}
                  />
                </label>
                <label>
                  Assumed implied volatility (%)
                  <input
                    type="number"
                    min="1"
                    step="0.5"
                    value={premiumVolatility}
                    onChange={(event) => setPremiumVolatility(event.target.value)}
                  />
                  {impliedVolatility !== null && (
                    <button
                      type="button"
                      className="option-quick-pill"
                      onClick={() => setPremiumVolatility(impliedVolatility.toFixed(1))}
                    >
                      Use quote IV ({impliedVolatility.toFixed(1)}%)
                    </button>
                  )}
                </label>
              </div>
              {preExpiryScenario && (
                <div className="option-scenario-table" role="table" aria-label="Before-expiry premium estimates">
                  <div className="option-scenario-row option-scenario-header" role="row">
                    <span role="columnheader">Scenario</span>
                    <span role="columnheader">Index level</span>
                    <span role="columnheader">Estimated premium</span>
                    <span role="columnheader">Estimated P&amp;L</span>
                  </div>
                  <div className="option-scenario-row" role="row">
                    <span role="cell">{selectedIndex.name} {analysis.contract.optionType === 'CE' ? 'gains' : 'falls'} {formatPrice(Math.abs(premiumMoveValue))} points</span>
                    <span role="cell">{formatPrice(preExpiryScenario.targetUnderlying)}</span>
                    <span role="cell">₹{formatPrice(preExpiryScenario.estimate.targetPremium)}</span>
                    <span role="cell">
                      {(preExpiryScenario.estimate.targetPremium - premiumValue) * quantityValue < 0 ? '−' : '+'}₹
                      {formatPrice(Math.abs((preExpiryScenario.estimate.targetPremium - premiumValue) * quantityValue))}
                    </span>
                  </div>
                  <div className="option-scenario-row" role="row">
                    <span role="cell">Technical stop hit ({formatUnderlyingMove(analysis.setup.stop, analysis.underlyingPrice)})</span>
                    <span role="cell">{formatPrice(analysis.setup.stop)}</span>
                    <span role="cell">₹{formatPrice(preExpiryScenario.stopEstimate.targetPremium)}</span>
                    <span role="cell">
                      {(preExpiryScenario.stopEstimate.targetPremium - premiumValue) * quantityValue < 0 ? '−' : '+'}₹
                      {formatPrice(Math.abs((preExpiryScenario.stopEstimate.targetPremium - premiumValue) * quantityValue))}
                    </span>
                  </div>
                </div>
              )}
              <h4>Underlying move and option expiry scenarios</h4>
              <p className="subtle-note">
                Shows the underlying-index move from its current value. Option P&amp;L is intrinsic value at expiry minus your entered premium, for the entered quantity; it is not a forecast of the option’s price before expiry.
              </p>
              <div className="option-scenario-table" role="table" aria-label="Underlying and option expiry scenarios">
                <div className="option-scenario-row option-scenario-header" role="row">
                  <span role="columnheader">Scenario</span>
                  <span role="columnheader">Index level</span>
                  <span role="columnheader">Index move</span>
                  <span role="columnheader">Option P&amp;L at expiry</span>
                </div>
                {scenarioLevels.map(({ label, underlying }) => {
                  const pnl = calculateOptionExpiryPnl(
                    analysis.contract.optionType,
                    analysis.contract.strike,
                    premiumValue,
                    underlying,
                    quantityValue,
                  );
                  return (
                    <div className="option-scenario-row" role="row" key={label}>
                      <span role="cell">{label}</span>
                      <span role="cell">{formatPrice(underlying)}</span>
                      <span role="cell">{formatUnderlyingMove(underlying, analysis.underlyingPrice)}</span>
                      <span role="cell">{pnl.totalPnl < 0 ? '−' : '+'}₹{formatPrice(Math.abs(pnl.totalPnl))}</span>
                    </div>
                  );
                })}
              </div>
              {(() => {
                const breakEven = calculateOptionExpiryPnl(
                  analysis.contract.optionType,
                  analysis.contract.strike,
                  premiumValue,
                  analysis.underlyingPrice,
                  quantityValue,
                );
                return (
                  <p className="subtle-note">
                    Expiry break-even: {formatPrice(breakEven.breakEven)} index points. Maximum premium-at-risk: ₹{formatPrice(breakEven.maximumLoss)} for {quantityValue} unit(s), before costs.
                  </p>
                );
              })()}
            </div>
          )}
          {analysis.expired
            ? <p className="options-error" role="status">This contract expired on {formatExpiry(analysis.contract.expiryDate)}. No entry, stop, or target is shown for an expired contract.</p>
            : (
              <p className="subtle-note">
                Levels are technical references on the underlying index, derived from completed {analysis.timeframe.toLowerCase()} candles using {analysis.setup.method.toLowerCase()}.
                They are not option premium entry, stop, or target prices. The trigger is a break of the last completed candle; confirm live data and risk independently.
              </p>
            )}
        </section>
      )}

      <section className="option-backtest" aria-labelledby="confirmed-option-reports-title">
        <div className="scanner-heading">
          <div>
            <h3 id="confirmed-option-reports-title">Confirmed option entry reports</h3>
            <p className="subtle-note">
              Saved in this browser for this user. Premium targets are model estimates; hit status uses later Groww delayed quotes while this index view is open.
            </p>
          </div>
          <div className="option-entry-report-actions">
            <button
              type="button"
              className="secondary-button"
              onClick={downloadOptionEntryReports}
              disabled={!entryReportState.reports.length}
            >
              Export JSON
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={downloadOptionEntryReportsCsv}
              disabled={!entryReportState.reports.length}
            >
              Export CSV for Excel
            </button>
          </div>
        </div>
        {entryReportState.error && <p className="options-error" role="alert">{entryReportState.error}</p>}
        {reportMessage && <p className="history-message" role="status">{reportMessage}</p>}
        {entryReportState.reports.length ? (
          <div className="option-entry-report-list" aria-label="Saved confirmed option entries">
            {entryReportState.reports.map((report) => (
              <article className="option-entry-report-card" key={report.id}>
                <header>
                  <strong>{report.contractSymbol}</strong>
                  <time dateTime={report.confirmedAt}>
                    {report.confirmedAt ? new Date(report.confirmedAt).toLocaleString() : 'Saved entry'}
                  </time>
                </header>
                <div className="option-entry-report-details">
                  <div><span>Direction · timeframe</span><strong>{report.direction || '—'} · {report.timeframe || '—'}</strong></div>
                  <div><span>Index value</span><strong>{formatPrice(report.underlyingPrice)}</strong></div>
                  <div>
                    <span>Entry trigger (index)</span>
                    <strong>{report.direction === 'Short' ? 'Below' : 'Above'} {formatPrice(report.entryTrigger)}</strong>
                  </div>
                  <div><span>Stop (index)</span><strong>{formatPrice(report.stop)}</strong></div>
                  <div><span>Target 1 (index)</span><strong>{formatPrice(report.target1)}</strong></div>
                  <div><span>Target 2 (index)</span><strong>{formatPrice(report.target2)}</strong></div>
                  <div>
                    <span>Premium entry · {report.premiumEntrySource || 'source unavailable'}</span>
                    <strong>₹{formatPrice(report.premiumEntry)}</strong>
                  </div>
                  <div>
                    <span>Premium target 1</span>
                    <strong>₹{formatPrice(report.premiumTarget1)} · {report.premiumTarget1HitAt
                      ? `Hit at ₹${formatPrice(report.premiumTarget1HitPrice)} · ${new Date(report.premiumTarget1HitAt).toLocaleString()}`
                      : 'Not hit'}</strong>
                  </div>
                  <div>
                    <span>Premium target 2</span>
                    <strong>₹{formatPrice(report.premiumTarget2)} · {report.premiumTarget2HitAt
                      ? `Hit at ₹${formatPrice(report.premiumTarget2HitPrice)} · ${new Date(report.premiumTarget2HitAt).toLocaleString()}`
                      : 'Not hit'}</strong>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="history-empty">No confirmed option entries have been saved yet. Reports are added when the selected index or an analyzed contract confirms an entry.</p>
        )}
        <p className="subtle-note">
          Premium targets are model estimates, not guaranteed fills. Target hits are based on delayed quote checks while this index view is active; index entry, stop, and target levels are references, not placed orders.
        </p>
      </section>
    </section>
  );
}
