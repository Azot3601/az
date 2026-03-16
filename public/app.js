const STORAGE_KEY = 'moex-portfolio-v1';

const state = {
  portfolio: loadPortfolio(),
  latestQuote: null,
  charts: {
    portfolio: null,
    index: null,
    relative: null,
  },
};

const tabButtons = document.querySelectorAll('.tab');
const tabContents = document.querySelectorAll('.tab-content');
const addForm = document.getElementById('addForm');
const fetchTickerBtn = document.getElementById('fetchTickerBtn');
const tickerInput = document.getElementById('tickerInput');
const lotsInput = document.getElementById('lotsInput');
const quotePreview = document.getElementById('quotePreview');
const positionsBody = document.getElementById('positionsBody');
const refreshBtn = document.getElementById('refreshBtn');
const totalValueEl = document.getElementById('totalValue');
const dailyPnLEl = document.getElementById('dailyPnL');
const allTimePnLEl = document.getElementById('allTimePnL');
const compareSummaryEl = document.getElementById('compareSummary');

const portfolioChartCtx = document.getElementById('portfolioChart');
const indexChartCtx = document.getElementById('indexChart');
const relativeChartCtx = document.getElementById('relativeChart');

function loadPortfolio() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return {
      createdAt: new Date().toISOString(),
      positions: [],
    };
  }
  try {
    return JSON.parse(raw);
  } catch {
    return {
      createdAt: new Date().toISOString(),
      positions: [],
    };
  }
}

function savePortfolio() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.portfolio));
}

function formatMoney(value) {
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    maximumFractionDigits: 2,
  }).format(value);
}

function formatSignedMoney(value) {
  const sign = value > 0 ? '+' : '';
  return `${sign}${formatMoney(value)}`;
}

function setSignedMetric(element, value) {
  element.textContent = formatSignedMoney(value);
  element.classList.remove('positive', 'negative');
  if (value > 0) element.classList.add('positive');
  if (value < 0) element.classList.add('negative');
}

async function getJson(url) {
  const response = await fetch(url);
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || 'Request failed');
  }
  return payload;
}

async function fetchTickerQuote() {
  const ticker = tickerInput.value.trim().toUpperCase();
  if (!ticker) return;

  quotePreview.textContent = 'Loading quote...';
  try {
    const quote = await getJson(`/api/security/${encodeURIComponent(ticker)}/quote`);
    state.latestQuote = quote;
    quotePreview.textContent = `${quote.ticker} (${quote.shortName}) · ${formatMoney(quote.price)} · lot size ${quote.lotSize}`;
  } catch (error) {
    state.latestQuote = null;
    quotePreview.textContent = error.message;
  }
}

function recalcSummary() {
  let totalValue = 0;
  let dailyPnL = 0;
  let allTimePnL = 0;

  state.portfolio.positions.forEach((position) => {
    const units = position.lots * position.lotSize;
    totalValue += (position.currentPrice ?? position.entryPrice) * units;
    dailyPnL += ((position.currentPrice ?? position.entryPrice) - (position.prevClose ?? position.entryPrice)) * units;
    allTimePnL += ((position.currentPrice ?? position.entryPrice) - position.entryPrice) * units;
  });

  totalValueEl.textContent = formatMoney(totalValue);
  setSignedMetric(dailyPnLEl, dailyPnL);
  setSignedMetric(allTimePnLEl, allTimePnL);
}

function removePosition(index) {
  state.portfolio.positions.splice(index, 1);
  savePortfolio();
  renderPositions();
  buildMetrics().catch((error) => {
    compareSummaryEl.textContent = error.message;
  });
}

function renderPositions() {
  positionsBody.innerHTML = '';

  state.portfolio.positions.forEach((position, index) => {
    const units = position.lots * position.lotSize;
    const currentPrice = position.currentPrice ?? position.entryPrice;
    const value = currentPrice * units;
    const day = (currentPrice - (position.prevClose ?? position.entryPrice)) * units;
    const all = (currentPrice - position.entryPrice) * units;

    const row = document.createElement('tr');
    row.innerHTML = `
      <td>${position.ticker}</td>
      <td>${position.shortName}</td>
      <td>${position.lots}</td>
      <td>${position.lotSize}</td>
      <td>${formatMoney(currentPrice)}</td>
      <td>${formatMoney(value)}</td>
      <td class="${day > 0 ? 'positive' : day < 0 ? 'negative' : ''}">${formatSignedMoney(day)}</td>
      <td class="${all > 0 ? 'positive' : all < 0 ? 'negative' : ''}">${formatSignedMoney(all)}</td>
      <td><button class="danger" data-remove="${index}">Remove</button></td>
    `;
    positionsBody.appendChild(row);
  });

  if (state.portfolio.positions.length === 0) {
    const emptyRow = document.createElement('tr');
    emptyRow.innerHTML = '<td colspan="9">No positions yet. Add a ticker to get started.</td>';
    positionsBody.appendChild(emptyRow);
  }

  positionsBody.querySelectorAll('[data-remove]').forEach((button) => {
    button.addEventListener('click', () => removePosition(Number(button.dataset.remove)));
  });

  recalcSummary();
}

async function refreshPositions() {
  if (!state.portfolio.positions.length) {
    renderPositions();
    return;
  }

  await Promise.all(
    state.portfolio.positions.map(async (position) => {
      try {
        const quote = await getJson(`/api/security/${encodeURIComponent(position.ticker)}/quote`);
        position.currentPrice = quote.price;
        position.prevClose = quote.prevClose;
        position.shortName = quote.shortName;
        position.lotSize = quote.lotSize;
      } catch {
        // keep existing values if request fails
      }
    }),
  );

  savePortfolio();
  renderPositions();
}

function buildDateRange(fromIso) {
  const startDate = new Date(fromIso);
  const today = new Date();

  const start = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  const dates = [];
  const current = new Date(start);

  while (current <= end) {
    dates.push(current.toISOString().slice(0, 10));
    current.setDate(current.getDate() + 1);
  }

  return dates;
}

function findNearestPriceByDate(candles, date, fallback = 0) {
  const direct = candles.get(date);
  if (direct != null) return direct;

  const sortedDates = [...candles.keys()].sort();
  for (let i = sortedDates.length - 1; i >= 0; i -= 1) {
    if (sortedDates[i] <= date) {
      return candles.get(sortedDates[i]);
    }
  }

  return fallback;
}

function destroyCharts() {
  Object.keys(state.charts).forEach((key) => {
    if (state.charts[key]) {
      state.charts[key].destroy();
      state.charts[key] = null;
    }
  });
}

async function buildMetrics() {
  if (!state.portfolio.positions.length) {
    destroyCharts();
    compareSummaryEl.textContent = 'Add at least one position to see analytics.';
    return;
  }

  const fromDate = state.portfolio.createdAt.slice(0, 10);
  const tillDate = new Date().toISOString().slice(0, 10);
  const timeline = buildDateRange(state.portfolio.createdAt);

  const historyByTicker = new Map();
  await Promise.all(
    state.portfolio.positions.map(async (position) => {
      const payload = await getJson(
        `/api/security/${encodeURIComponent(position.ticker)}/history?from=${fromDate}&till=${tillDate}`,
      );
      const map = new Map(payload.candles.map((candle) => [candle.date, candle.close]));
      historyByTicker.set(position.ticker, map);
    }),
  );

  const indexPayload = await getJson(`/api/index/history?from=${fromDate}&till=${tillDate}&symbol=IMOEX`);
  const indexMap = new Map(indexPayload.candles.map((candle) => [candle.date, candle.close]));

  const portfolioSeries = timeline.map((date) => {
    let dayValue = 0;
    state.portfolio.positions.forEach((position) => {
      const units = position.lots * position.lotSize;
      const candles = historyByTicker.get(position.ticker) ?? new Map();
      const historical = findNearestPriceByDate(candles, date, position.entryPrice);
      dayValue += historical * units;
    });
    return dayValue;
  });

  const indexSeries = timeline.map((date) => findNearestPriceByDate(indexMap, date, 0));

  const portfolioBaseline = portfolioSeries[0] || 1;
  const indexBaseline = indexSeries[0] || 1;
  const relativeSeries = timeline.map((_, i) => {
    const portfolioReturn = (portfolioSeries[i] - portfolioBaseline) / portfolioBaseline;
    const indexReturn = (indexSeries[i] - indexBaseline) / indexBaseline;
    return (portfolioReturn - indexReturn) * 100;
  });

  const latestRelative = relativeSeries[relativeSeries.length - 1] ?? 0;
  compareSummaryEl.textContent =
    latestRelative >= 0
      ? `Portfolio is outperforming IMOEX by ${latestRelative.toFixed(2)}% over selected period.`
      : `Portfolio is underperforming IMOEX by ${Math.abs(latestRelative).toFixed(2)}% over selected period.`;

  destroyCharts();

  state.charts.portfolio = new Chart(portfolioChartCtx, {
    type: 'line',
    data: {
      labels: timeline,
      datasets: [
        {
          label: 'Portfolio value (RUB)',
          data: portfolioSeries,
          borderColor: '#2962ff',
          borderWidth: 2,
          fill: false,
          tension: 0.2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
    },
  });

  state.charts.index = new Chart(indexChartCtx, {
    type: 'line',
    data: {
      labels: timeline,
      datasets: [
        {
          label: 'IMOEX index',
          data: indexSeries,
          borderColor: '#0f9d58',
          borderWidth: 2,
          fill: false,
          tension: 0.2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
    },
  });

  state.charts.relative = new Chart(relativeChartCtx, {
    type: 'bar',
    data: {
      labels: timeline,
      datasets: [
        {
          label: 'Portfolio - IMOEX (%)',
          data: relativeSeries,
          backgroundColor: relativeSeries.map((value) => (value >= 0 ? '#0f9d58aa' : '#d93025aa')),
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
    },
  });
}

tabButtons.forEach((button) => {
  button.addEventListener('click', async () => {
    tabButtons.forEach((item) => item.classList.remove('active'));
    tabContents.forEach((item) => item.classList.remove('active'));
    button.classList.add('active');
    document.getElementById(button.dataset.tab).classList.add('active');

    if (button.dataset.tab === 'metrics') {
      try {
        await refreshPositions();
        await buildMetrics();
      } catch (error) {
        compareSummaryEl.textContent = error.message;
      }
    }
  });
});

fetchTickerBtn.addEventListener('click', () => {
  fetchTickerQuote();
});

addForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const ticker = tickerInput.value.trim().toUpperCase();
  const lots = Number(lotsInput.value);

  if (!ticker || !Number.isInteger(lots) || lots <= 0) {
    quotePreview.textContent = 'Please enter a valid ticker and a positive number of lots.';
    return;
  }

  try {
    const quote =
      state.latestQuote?.ticker === ticker
        ? state.latestQuote
        : await getJson(`/api/security/${encodeURIComponent(ticker)}/quote`);

    state.portfolio.positions.push({
      ticker: quote.ticker,
      shortName: quote.shortName,
      lots,
      lotSize: quote.lotSize,
      entryPrice: quote.price,
      currentPrice: quote.price,
      prevClose: quote.prevClose,
      entryDate: new Date().toISOString(),
    });

    savePortfolio();
    addForm.reset();
    state.latestQuote = null;
    quotePreview.textContent = 'Security added. You can add another one.';
    renderPositions();
  } catch (error) {
    quotePreview.textContent = error.message;
  }
});

refreshBtn.addEventListener('click', async () => {
  refreshBtn.disabled = true;
  refreshBtn.textContent = 'Refreshing...';
  await refreshPositions();
  refreshBtn.disabled = false;
  refreshBtn.textContent = 'Refresh prices';
});

(async function init() {
  renderPositions();
  await refreshPositions();
})();
