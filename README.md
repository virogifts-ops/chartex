# 📈 CharteX

A mobile-first dashboard for tracking and charting crypto and stocks. Plain HTML, CSS and JavaScript, with no API keys.

## Features

- Live crypto prices from Binance (WebSocket)
- Stock prices from Yahoo Finance, refreshed every minute
- Editable watchlists, saved in your browser
- Line and candlestick charts with candle sizes from 1 minute to 3 years
- Swipe to scroll, pinch to zoom
- Open, high, low and volume for the latest candle
- Indicators: volume, SMA 20, EMA 50, Bollinger Bands, RSI, MACD
- Drawing: horizontal and trend lines, Fibonacci, freehand, drag to edit, undo and clear
- Drawings are saved per symbol on your device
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

## Host on GitHub Pages

Crypto works as is. Stocks need a proxy, because Yahoo blocks direct browser requests:

1. Create a Cloudflare Worker and paste in `worker.js`.
2. Set `ALLOWED_ORIGIN` in the Worker to your site's origin.
3. Set `STOCK_PROXY` in `js/api.js` to the Worker's URL.

## Notes

- Yahoo's chart endpoint is unofficial and can change or rate-limit without notice.
- Data may be delayed. For information only, not financial advice.
