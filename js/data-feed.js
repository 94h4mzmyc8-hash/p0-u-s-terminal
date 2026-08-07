/**
 * Multi-exchange public market data feed (no API keys)
 * Binance: klines, trades, depth
 * Bybit: trades (for multi-exchange CVD)
 */
const DataFeed = (() => {
  const REST = 'https://api.binance.com/api/v3';
  const FAPI = 'https://fapi.binance.com/fapi/v1';

  let ws = null;
  let bybitWs = null;
  let currentSymbol = 'BTCUSDT';
  let currentInterval = '5m';
  let listeners = {
    kline: [],
    trade: [],
    bybitTrade: [],
    depth: [],
    status: [],
    error: []
  };
  let reconnectTimer = null;
  let bybitReconnectTimer = null;
  let intentionalClose = false;

  function on(event, cb) {
    if (listeners[event]) listeners[event].push(cb);
  }

  function emit(event, data) {
    (listeners[event] || []).forEach(cb => {
      try { cb(data); } catch (e) { console.error(e); }
    });
  }

  async function fetchKlines(symbol, interval, limit = 300) {
    const url = `${REST}/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Klines HTTP ${res.status}`);
    const raw = await res.json();
    return raw.map(k => ({
      time: Math.floor(k[0] / 1000),
      open: +k[1],
      high: +k[2],
      low: +k[3],
      close: +k[4],
      volume: +k[5],
      closeTime: k[6],
      quoteVolume: +k[7],
      trades: k[8],
      buyVol: +k[9],
      buyQuote: +k[10]
    }));
  }

  async function fetch24hTicker(symbol) {
    const res = await fetch(`${REST}/ticker/24hr?symbol=${symbol}`);
    if (!res.ok) return null;
    return res.json();
  }

  async function fetchPremiumIndex(symbol) {
    try {
      const res = await fetch(`${FAPI}/premiumIndex?symbol=${symbol}`);
      if (!res.ok) return null;
      return res.json();
    } catch {
      return null;
    }
  }

  async function fetchDepth(symbol, limit = 20) {
    try {
      const res = await fetch(`${REST}/depth?symbol=${symbol}&limit=${limit}`);
      if (!res.ok) return null;
      const d = await res.json();
      return {
        bids: d.bids.map(([p, q]) => [+p, +q]),
        asks: d.asks.map(([p, q]) => [+p, +q])
      };
    } catch {
      return null;
    }
  }

  function connect(symbol = currentSymbol, interval = currentInterval) {
    intentionalClose = true;
    if (ws) { try { ws.close(); } catch (_) {} ws = null; }
    if (bybitWs) { try { bybitWs.close(); } catch (_) {} bybitWs = null; }
    intentionalClose = false;

    currentSymbol = symbol.toUpperCase();
    currentInterval = interval;
    const s = currentSymbol.toLowerCase();

    const combined =
      `wss://stream.binance.com:9443/stream?streams=${s}@kline_${interval}/${s}@trade/${s}@depth20@100ms`;

    ws = new WebSocket(combined);
    emit('status', { connected: false, symbol: currentSymbol, interval });

    ws.onopen = () => {
      emit('status', { connected: true, symbol: currentSymbol, interval });
      console.log('[WS] Binance connected', currentSymbol, interval);
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        const stream = msg.stream || '';
        const data = msg.data;

        if (stream.includes('@kline')) {
          const k = data.k;
          emit('kline', {
            time: Math.floor(k.t / 1000),
            open: +k.o,
            high: +k.h,
            low: +k.l,
            close: +k.c,
            volume: +k.v,
            buyVol: +k.V,
            closed: k.x
          });
        } else if (stream.includes('@trade')) {
          const isBuy = data.m === false;
          emit('trade', {
            time: data.T,
            price: +data.p,
            qty: +data.q,
            isBuy,
            tradeId: data.t,
            exchange: 'binance'
          });
        } else if (stream.includes('@depth')) {
          emit('depth', {
            bids: (data.bids || []).map(([p, q]) => [+p, +q]),
            asks: (data.asks || []).map(([p, q]) => [+p, +q]),
            lastUpdateId: data.lastUpdateId
          });
        }
      } catch (e) {
        console.warn('WS parse error', e);
      }
    };

    ws.onerror = (err) => {
      console.error('[WS] error', err);
      emit('error', err);
      emit('status', { connected: false, symbol: currentSymbol, interval });
    };

    ws.onclose = () => {
      emit('status', { connected: false, symbol: currentSymbol, interval });
      if (!intentionalClose) {
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => connect(currentSymbol, currentInterval), 3000);
      }
    };

    // Bybit public trade stream for multi-exchange CVD
    connectBybit(currentSymbol);
  }

  function connectBybit(symbol) {
    // Bybit linear: BTCUSDT etc.
    const topic = `publicTrade.${symbol}`;
    try {
      bybitWs = new WebSocket('wss://stream.bybit.com/v5/public/linear');
      bybitWs.onopen = () => {
        bybitWs.send(JSON.stringify({ op: 'subscribe', args: [topic] }));
        console.log('[WS] Bybit subscribed', topic);
      };
      bybitWs.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.topic && msg.topic.startsWith('publicTrade') && msg.data) {
            (msg.data || []).forEach(t => {
              const isBuy = t.S === 'Buy';
              emit('bybitTrade', {
                time: t.T,
                price: +t.p,
                qty: +t.v,
                isBuy,
                tradeId: t.i,
                exchange: 'bybit'
              });
            });
          }
        } catch (_) {}
      };
      bybitWs.onclose = () => {
        if (!intentionalClose) {
          clearTimeout(bybitReconnectTimer);
          bybitReconnectTimer = setTimeout(() => connectBybit(currentSymbol), 4000);
        }
      };
      bybitWs.onerror = () => {};
    } catch (e) {
      console.warn('Bybit WS failed', e);
    }
  }

  function disconnect() {
    intentionalClose = true;
    clearTimeout(reconnectTimer);
    clearTimeout(bybitReconnectTimer);
    if (ws) { try { ws.close(); } catch (_) {} ws = null; }
    if (bybitWs) { try { bybitWs.close(); } catch (_) {} bybitWs = null; }
  }

  function getSymbol() { return currentSymbol; }
  function getInterval() { return currentInterval; }

  return {
    on,
    fetchKlines,
    fetch24hTicker,
    fetchPremiumIndex,
    fetchDepth,
    connect,
    disconnect,
    getSymbol,
    getInterval
  };
})();
