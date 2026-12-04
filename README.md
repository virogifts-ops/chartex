# 📈 CharteX

A mobile-first dashboard for tracking and charting crypto and stocks. Plain HTML, CSS and JavaScript, with no API keys.

## Features

- Live crypto prices from Binance (WebSocket)
- Stock prices from Yahoo Finance, refreshed every minute
- Editable watchlists, saved in your browser
- Line and candlestick charts: 1H, 1D, 1W, 1M, 1Y
- Open, high, low and volume for the selected period
- Indicators: volume, SMA 20, EMA 50, Bollinger Bands, RSI, MACD
- Drawing: horizontal and trend lines, Fibonacci, freehand, drag to edit, undo and clear
- Drawings are saved per symbol on your device

## Run locally

```bash
python3 server.py
```

Open http://localhost:8000

## Host on GitHub Pages

Crypto works as is. Stocks need a proxy, because Yahoo blocks direct browser requests:

1. Create a Cloudflare Worker and paste in `worker.js`.
2. Set `ALLOWED_ORIGIN` in the Worker to your site's origin.
3. Set `STOCK_PROXY` in `js/api.js` to the Worker's URL.

## Notes

- Yahoo's chart endpoint is unofficial and can change or rate-limit without notice.
- Data may be delayed. For information only, not financial advice.
