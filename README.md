# Aether Terminal — Professional Crypto Signal Engine

Browser-native real-time crypto terminal that generates **trade entry setups** (Buy / Sell + Stop-Loss + Take-Profit + Hold/Close) from public exchange tick data.

**No API keys required** for market data. Optional webhook URL for Discord/Telegram alerts.

---

## Features

| Feature | Status |
|---------|--------|
| Live tick / trade stream (Binance) | ✅ |
| Multi-exchange CVD (Binance + Bybit) | ✅ |
| Order book depth (live L2) | ✅ |
| Footprint / volume-by-price (live bar) | ✅ |
| Candlestick chart (1m · 5m · 15m · 1h · 4h · 1d) | ✅ |
| Volume + Delta histograms | ✅ |
| CVD + multi-exchange CVD | ✅ |
| Multi-factor signal engine | ✅ |
| **Multi-timeframe confluence filter** | ✅ |
| **Session + volatility regime filter** | ✅ |
| ATR-based SL / TP + chart price lines | ✅ |
| Hold / Caution / Close recommendation | ✅ |
| **Auto-outcome labeling** (price vs SL/TP) | ✅ |
| Adaptive weight learning from outcomes | ✅ |
| **Paper trading ledger + equity curve** | ✅ |
| **Historical backtest** on loaded bars | ✅ |
| **Discord / Telegram / webhook alerts** | ✅ |
| Position size calculator | ✅ |
| Signal history + JSON export | ✅ |
| Funding rate, latency, dark/light theme | ✅ |

---

## Quick Start (local)

```bash
cd crypto-terminal
python3 -m http.server 8080
# open http://localhost:8080
```

Or open `index.html` in Chrome / Edge / Firefox.

---

## Run from GitHub

Yes. Two common options:

### 1. GitHub Pages (easiest public demo)

1. Create a new repo (e.g. `aether-terminal`).
2. Push the contents of this `crypto-terminal` folder to the repo root (or a `/docs` folder).
3. In repo **Settings → Pages**:
   - Source: **Deploy from a branch**
   - Branch: `main` (or `master`), folder `/` (or `/docs`)
4. After a minute, open `https://<your-username>.github.io/<repo-name>/`

WebSockets to Binance/Bybit work from GitHub Pages (HTTPS). No backend needed.

### 2. Clone and run locally

```bash
git clone https://github.com/<you>/aether-terminal.git
cd aether-terminal
python3 -m http.server 8080
```

### Optional: single-file deploy

Any static host works: Netlify, Vercel, Cloudflare Pages, S3, etc. Just upload the folder.

---

## Signal Engine

1. **Data** → Binance REST klines + live `@kline` / `@trade` / `@depth` + Bybit trades  
2. **Indicators** → RSI, MACD, EMA stack, Bollinger, ATR, ATR percentile, CVD  
3. **Filters** → MTF agreement, skip low-vol (ATR p20), optional session  
4. **Confluence** → Weighted votes; min confidence + ≥2 reasons  
5. **Risk** → SL = 1.5× ATR, TP = 1:2 RR  
6. **Management** → Auto close on SL/TP; opposite high-confidence signal  
7. **Learning** → Auto-label + manual mark → soft weight update  

---

## Architecture

```
index.html
├── css/styles.css
└── js/
    ├── indicators.js
    ├── signal-engine.js
    ├── ml-adapter.js       # history + auto-label + weights
    ├── paper-ledger.js     # paper PnL + equity curve
    ├── alerts.js           # webhook / Discord
    ├── backtest.js
    ├── data-feed.js        # Binance + Bybit
    └── app.js
```

---

## TensorFlow.js / heavier ML

The current adaptive layer is pure JS (online weight updates). To upgrade:

1. Collect labeled history via **Export JSON**
2. Train offline (Python LightGBM / sklearn) or in-browser with TensorFlow.js
3. Load a weight vector or model into `SignalEngine.setWeights()` / a new classifier hook

The feature vectors are already stored on every signal for this purpose.

---

## Disclaimer

Educational and research use only. Cryptocurrency trading involves substantial risk of loss. Past performance (including adaptive weights and backtests) is not indicative of future results.

---

## License

MIT
