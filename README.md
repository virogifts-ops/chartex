# 📈 CharteX

A mobile-first dashboard for tracking and charting crypto and stocks. Plain HTML, CSS and JavaScript, with no API keys.

## Features

- Live crypto prices from Binance (WebSocket)
- Stock prices from Yahoo Finance, refreshed every minute
- Side menu to reorder watchlists by dragging
- Editable watchlists, saved in your browser
- Line and candlestick charts with candle sizes from 1 minute to 3 years
- Swipe to scroll, pinch to zoom
- Open, high, low and volume for the latest candle
- Indicators: volume, SMA 20, EMA 50, Bollinger Bands, RSI, MACD
- Drawing: horizontal and trend lines, Fibonacci, freehand, drag to edit, magnet snap, undo and clear
- Drawings are saved per symbol on your device
- Suggestions as you type for coins and stock tickers
- Enter holdings as a number of coins or shares, or as a £ or $ value
- Several named portfolios with totals, daily change and profit or loss, stored on your device
- Holdings value and price alerts for each symbol (alerts work while the app is open)
- Crypto priced in BTC, and the Fear & Greed barometer using the alternative.me index

## Install on your phone

Add it to your home screen (Safari: Share, then Add to Home Screen. Chrome: menu, then Install app). Price alerts, and the dot on the app icon, only work while the app is running; support varies by device.

Holdings, alerts and drawings are stored only in your browser. Clearing its data erases them.

## Run locally

```bash
python3 server.py
```

Open http://localhost:8000

## Stocks on GitHub Pages

Yahoo blocks direct browser requests, so the live site uses the Cloudflare Worker in `worker.js` (settings in `wrangler.jsonc`). Its address is set in `js/api.js`. If you host a copy elsewhere, change that address and `ALLOWED_ORIGIN` in `worker.js`.

## Notes

- Yahoo's chart endpoint is unofficial and can change or rate-limit without notice.
- Data may be delayed. For information only, not financial advice.
