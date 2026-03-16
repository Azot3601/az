import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { execFile } from 'child_process';
import { promisify } from 'util';

const app = express();
const PORT = process.env.PORT || 3000;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(express.static(path.join(__dirname, 'public')));

const MOEX_BASE = 'https://iss.moex.com/iss';

function rowsToObjects(dataset) {
  const [columns, data] = [dataset.columns ?? [], dataset.data ?? []];
  return data.map((row) =>
    Object.fromEntries(columns.map((col, i) => [col, row[i]])),
  );
}

const execFileAsync = promisify(execFile);

async function fetchJson(url) {
  try {
    const { stdout } = await execFileAsync('curl', ['-sS', '--fail', url], {
      maxBuffer: 1024 * 1024 * 16,
    });
    return JSON.parse(stdout);
  } catch (error) {
    throw new Error(`MOEX request failed for ${url}: ${error.message}`);
  }
}

async function fetchSecurityQuote(ticker) {
  const url = `${MOEX_BASE}/engines/stock/markets/shares/securities/${encodeURIComponent(ticker)}.json?iss.meta=off`;
  const payload = await fetchJson(url);

  const marketDataRows = rowsToObjects(payload.marketdata ?? {});
  const securityRows = rowsToObjects(payload.securities ?? {});

  if (!marketDataRows.length || !securityRows.length) {
    throw new Error(`Ticker ${ticker} was not found on MOEX shares market`);
  }

  const md = marketDataRows[0];
  const sec = securityRows[0];

  const price = Number(md.LAST ?? md.MARKETPRICE ?? md.LCLOSEPRICE ?? 0);
  const prevClose = Number(md.PREVPRICE ?? md.PREVCLOSEPRICE ?? sec.PREVPRICE ?? sec.PREVLEGALCLOSEPRICE ?? price);
  const lotSize = Number(sec.LOTSIZE ?? 1);
  const shortName = sec.SHORTNAME ?? ticker;

  if (!price || Number.isNaN(price)) {
    throw new Error(`No live price available for ${ticker}`);
  }

  return {
    ticker,
    shortName,
    price,
    prevClose: Number.isFinite(prevClose) ? prevClose : price,
    lotSize,
    updatedAt: new Date().toISOString(),
  };
}

async function fetchCandles(ticker, from, till, market = 'shares') {
  const url = `${MOEX_BASE}/engines/stock/markets/${market}/securities/${encodeURIComponent(ticker)}/candles.json?iss.meta=off&interval=24&from=${encodeURIComponent(from)}&till=${encodeURIComponent(till)}`;
  const payload = await fetchJson(url);
  const candleRows = rowsToObjects(payload.candles ?? {});

  return candleRows
    .filter((row) => row.begin && row.close != null)
    .map((row) => ({
      date: row.begin.slice(0, 10),
      close: Number(row.close),
    }));
}

app.get('/api/security/:ticker/quote', async (req, res) => {
  try {
    const ticker = req.params.ticker.trim().toUpperCase();
    const quote = await fetchSecurityQuote(ticker);
    res.json(quote);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get('/api/security/:ticker/history', async (req, res) => {
  try {
    const ticker = req.params.ticker.trim().toUpperCase();
    const { from, till } = req.query;
    if (!from || !till) {
      return res.status(400).json({ error: 'Query params "from" and "till" are required' });
    }

    const candles = await fetchCandles(ticker, String(from), String(till), 'shares');
    return res.json({ ticker, candles });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
});

app.get('/api/index/quote', async (_req, res) => {
  try {
    const quote = await fetchSecurityQuote('IMOEX');
    res.json(quote);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get('/api/index/history', async (req, res) => {
  try {
    const { from, till, symbol = 'IMOEX' } = req.query;
    if (!from || !till) {
      return res.status(400).json({ error: 'Query params "from" and "till" are required' });
    }

    const candles = await fetchCandles(String(symbol).toUpperCase(), String(from), String(till), 'index');
    return res.json({ symbol: String(symbol).toUpperCase(), candles });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
});

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public/index.html'));
});

app.listen(PORT, () => {
  console.log(`MOEX portfolio app is running on http://localhost:${PORT}`);
});
