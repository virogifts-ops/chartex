# 📈 CharteX

A mobile-first dashboard for tracking and charting crypto and stocks. Plain HTML, CSS and JavaScript, with no API keys.

## Features

- Live crypto prices from Binance (WebSocket)
- Stock prices from Yahoo Finance, refreshed every minute
- Side menu to reorder watchlists by dragging
- Editable watchlists, saved in your browser
- Line, area, candlestick, bar and Heikin Ashi charts with candle sizes from 1 minute to 3 years
- Wide layout on computers and sideways phones, with the watchlist on the right and a drawing toolbar on the left
- Swipe to scroll, pinch to zoom
- Open, high, low and volume for the latest candle
- Indicators: volume, SMA 20, 50 and 200, EMA 20 and 50, Bollinger Bands, RSI, MACD
- Drawing: horizontal, vertical, trend, ray and extended lines, arrows, channels, rectangles, Fibonacci, measure, text notes, freehand, drag to edit, magnet snap, undo and clear
- Drawing tools and indicators grouped into pop-out menus, with a list of drawings to hide, lock or delete
- Drawings are saved per symbol on your device
- Metals (gold, silver, platinum, palladium, copper) and Forex sections with their own watchlists, search and portfolio entries
- Elliott Wave auto-count: impulses (1-2-3-4-5) with ABC corrections, wave ratios, pullback/rebound targets and the level where the count fails
- Fair Value Gap indicator: shaded bands for gaps price has not yet traded back through
- Harmonic pattern finder (Gartley, Bat, Butterfly, Crab, Deep Crab, Cypher, Shark, AB=CD) with reversal zones, targets, failure levels and past patterns. It describes shapes and does not predict prices
- All history and log scale buttons. Bitcoin goes back to 2011 where Bitstamp is reachable; short stock candle sizes are limited by Yahoo
- Suggestions as you type for coins and stock tickers
- Enter holdings as a number of coins or shares, or as a money value
- Several named portfolios with totals, daily change and profit or loss, stored on your device
- Choose your currency for holdings and totals
- Share a portfolio as an image or PDF, with a 1 month, 6 month or 1 year trend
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
