# MOEX Portfolio Tracker

A responsive web application for tracking a stock portfolio on the Moscow Exchange (MOEX), including:

- Portfolio management by ticker
- Live position valuation from MOEX ISS API
- Daily and all-time profit/loss
- Metrics dashboard with portfolio performance, IMOEX index history, and relative out/underperformance

## Tech stack

- Node.js + Express (backend + static file serving)
- Vanilla HTML/CSS/JavaScript frontend
- Chart.js for analytics visualizations
- MOEX ISS API as data source (`iss.moex.com`)

## Run locally

1. Install dependencies:

```bash
npm install
```

2. Start the application:

```bash
npm start
```

3. Open in browser:

- http://localhost:3000

## API endpoints used in this app

- `GET /api/security/:ticker/quote` -> current quote for MOEX shares ticker
- `GET /api/security/:ticker/history?from=YYYY-MM-DD&till=YYYY-MM-DD` -> daily candles for ticker
- `GET /api/index/quote` -> current IMOEX quote
- `GET /api/index/history?from=YYYY-MM-DD&till=YYYY-MM-DD&symbol=IMOEX` -> daily index candles

The backend proxies requests to MOEX ISS API and returns simplified JSON to the frontend.

## Persistence and calculations

- Portfolio data is stored in browser `localStorage`.
- Each position stores entry price/date, lots, and lot size.
- Current portfolio metrics:
  - **Total value** = sum of all position current values
  - **Daily P/L** = sum of `(current price - previous close) * quantity`
  - **All-time P/L** = sum of `(current price - entry price) * quantity`
- Metrics tab builds historical series from portfolio creation date to today and compares returns vs IMOEX.

## Responsive design

- Mobile-friendly layout
- Horizontal scroll for wide table on small screens
- Touch-friendly input/button sizes
