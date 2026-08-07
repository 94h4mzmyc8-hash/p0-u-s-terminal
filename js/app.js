/**
 * Aether Terminal — main application controller (full feature set)
 */
(function () {
  'use strict';

  let bars = [];
  let higherBars = [];
  let chart = null;
  let candleSeries = null;
  let volumeSeries = null;
  let deltaSeries = null;
  let equityChart = null;
  let equitySeries = null;
  let activeSignal = null;
  let priceLines = [];
  let cvd = 0;
  let multiCvd = 0;
  let lastDelta = 0;
  let latencySamples = [];
  let darkTheme = true;
  let footprint = {}; // price -> {buy, sell} for current bar
  let depthData = { bids: [], asks: [] };

  const HIGHER_TF = { '1m': '15m', '5m': '1h', '15m': '4h', '1h': '4h', '4h': '1d', '1d': '1d' };

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  function fmt(n) {
    if (n == null) return '—';
    return n > 100 ? n.toFixed(2) : n.toFixed(4);
  }
  function fmtVol(n) {
    if (n == null) return '—';
    if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(2) + 'M';
    if (Math.abs(n) >= 1e3) return (n / 1e3).toFixed(1) + 'K';
    return n.toFixed(2);
  }

  function initChart() {
    const container = $('#chartContainer');
    chart = LightweightCharts.createChart(container, {
      layout: {
        background: { type: 'solid', color: '#0a0e17' },
        textColor: '#94a3b8',
        fontFamily: "'JetBrains Mono', monospace"
      },
      grid: {
        vertLines: { color: 'rgba(31,42,60,0.5)' },
        horzLines: { color: 'rgba(31,42,60,0.5)' }
      },
      crosshair: {
        mode: LightweightCharts.CrosshairMode.Normal,
        vertLine: { color: 'rgba(34,211,238,0.4)', width: 1 },
        horzLine: { color: 'rgba(34,211,238,0.4)', width: 1 }
      },
      rightPriceScale: {
        borderColor: '#1f2a3c',
        scaleMargins: { top: 0.08, bottom: 0.28 }
      },
      timeScale: { borderColor: '#1f2a3c', timeVisible: true, secondsVisible: false },
      watermark: { visible: true, text: 'AETHER', color: 'rgba(34,211,238,0.06)', fontSize: 48 }
    });

    candleSeries = chart.addCandlestickSeries({
      upColor: '#10b981', downColor: '#ef4444',
      borderUpColor: '#10b981', borderDownColor: '#ef4444',
      wickUpColor: '#10b981', wickDownColor: '#ef4444'
    });

    volumeSeries = chart.addHistogramSeries({
      priceFormat: { type: 'volume' }, priceScaleId: 'vol', color: 'rgba(148,163,184,0.4)'
    });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.78, bottom: 0.12 } });

    deltaSeries = chart.addHistogramSeries({
      priceFormat: { type: 'volume' }, priceScaleId: 'delta', color: '#22d3ee'
    });
    chart.priceScale('delta').applyOptions({ scaleMargins: { top: 0.90, bottom: 0 } });

    const ro = new ResizeObserver(() => {
      chart.applyOptions({ width: container.clientWidth, height: container.clientHeight });
    });
    ro.observe(container);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData) {
        $('#ohlcInfo').textContent = '';
        return;
      }
      const c = param.seriesData.get(candleSeries);
      if (!c) return;
      const v = param.seriesData.get(volumeSeries);
      const d = param.seriesData.get(deltaSeries);
      $('#ohlcInfo').innerHTML =
        `O <b>${fmt(c.open)}</b>  H <b>${fmt(c.high)}</b>  L <b>${fmt(c.low)}</b>  C <b>${fmt(c.close)}</b>` +
        (v ? `  Vol <b>${fmtVol(v.value)}</b>` : '') +
        (d ? `  Δ <b style="color:${d.value >= 0 ? '#10b981' : '#ef4444'}">${fmtVol(d.value)}</b>` : '');
    });
  }

  function initEquityChart() {
    const el = $('#equityChart');
    if (!el) return;
    equityChart = LightweightCharts.createChart(el, {
      layout: { background: { type: 'solid', color: 'transparent' }, textColor: '#94a3b8' },
      grid: { vertLines: { visible: false }, horzLines: { color: 'rgba(31,42,60,0.4)' } },
      rightPriceScale: { borderVisible: false },
      timeScale: { visible: false },
      height: 80
    });
    equitySeries = equityChart.addAreaSeries({
      lineColor: '#22d3ee', topColor: 'rgba(34,211,238,0.3)', bottomColor: 'rgba(34,211,238,0.02)', lineWidth: 2
    });
    updateEquityChart();
  }

  function updateEquityChart() {
    if (!equitySeries) return;
    const st = PaperLedger.getStats();
    const data = st.equityCurve.map((p, i) => ({ time: i + 1, value: p.e }));
    if (data.length) equitySeries.setData(data);
  }

  async function loadHistory(symbol, interval) {
    try {
      bars = await DataFeed.fetchKlines(symbol, interval, 400);
      candleSeries.setData(bars.map(b => ({
        time: b.time, open: b.open, high: b.high, low: b.low, close: b.close
      })));

      const volData = bars.map(b => ({
        time: b.time,
        value: b.volume,
        color: b.close >= b.open ? 'rgba(16,185,129,0.45)' : 'rgba(239,68,68,0.45)'
      }));
      volumeSeries.setData(volData);

      const deltaData = bars.map(b => {
        const buy = b.buyVol || (b.close >= b.open ? b.volume * 0.55 : b.volume * 0.45);
        const d = buy - (b.volume - buy);
        return { time: b.time, value: d, color: d >= 0 ? 'rgba(16,185,129,0.7)' : 'rgba(239,68,68,0.7)' };
      });
      deltaSeries.setData(deltaData);

      cvd = 0;
      bars.forEach(b => {
        const buy = b.buyVol || 0;
        cvd += buy - (b.volume - buy);
      });

      // Higher TF for MTF filter
      const htf = HIGHER_TF[interval] || '1h';
      try {
        higherBars = await DataFeed.fetchKlines(symbol, htf, 120);
      } catch (_) { higherBars = []; }

      updateMetrics();
      chart.timeScale().fitContent();
      runSignalEngine();
    } catch (e) {
      console.error('History load failed', e);
      alert('Failed to load market data. Check network.');
    }
  }

  function onKline(bar) {
    const last = bars[bars.length - 1];
    if (last && last.time === bar.time) {
      bars[bars.length - 1] = { ...last, ...bar };
    } else if (!last || bar.time > last.time) {
      bars.push(bar);
      if (bars.length > 500) bars.shift();
      footprint = {};
    }

    candleSeries.update({
      time: bar.time, open: bar.open, high: bar.high, low: bar.low, close: bar.close
    });

    const buy = bar.buyVol || (bar.close >= bar.open ? bar.volume * 0.55 : bar.volume * 0.45);
    const d = buy - (bar.volume - buy);

    volumeSeries.update({
      time: bar.time, value: bar.volume,
      color: bar.close >= bar.open ? 'rgba(16,185,129,0.45)' : 'rgba(239,68,68,0.45)'
    });
    deltaSeries.update({
      time: bar.time, value: d,
      color: d >= 0 ? 'rgba(16,185,129,0.7)' : 'rgba(239,68,68,0.7)'
    });

    lastDelta = d;
    updatePrice(bar.close);
    updateMetrics();
    renderFootprint();

    if (bar.closed) {
      runSignalEngine();
      manageActiveSignal(bar.close);
      MLAdapter.autoLabelOpen(bar.close);
      renderSignalTable();
      updateMLStats();
    }
  }

  function onTrade(t) {
    const now = Date.now();
    if (t.time) {
      latencySamples.push(now - t.time);
      if (latencySamples.length > 30) latencySamples.shift();
      const avg = latencySamples.reduce((a, b) => a + b, 0) / latencySamples.length;
      $('#latency').textContent = Math.round(avg) + ' ms';
    }

    const signed = t.isBuy ? t.qty : -t.qty;
    cvd += signed;
    multiCvd += signed;
    lastDelta = signed;
    appendTape(t);

    // Footprint
    const px = t.price.toFixed(t.price > 100 ? 1 : 3);
    if (!footprint[px]) footprint[px] = { buy: 0, sell: 0 };
    if (t.isBuy) footprint[px].buy += t.qty;
    else footprint[px].sell += t.qty;

    updateMetrics();
  }

  function onBybitTrade(t) {
    multiCvd += t.isBuy ? t.qty : -t.qty;
    updateMetrics();
  }

  function onDepth(d) {
    depthData = d;
    renderOrderBook();
  }

  function appendTape(t) {
    const tape = $('#tradeTape');
    const row = document.createElement('div');
    row.className = 'tape-row ' + (t.isBuy ? 'buy' : 'sell');
    row.innerHTML = `<span>${fmt(t.price)}</span><span class="tape-qty">${fmtVol(t.qty)}</span>`;
    tape.prepend(row);
    while (tape.children.length > 80) tape.removeChild(tape.lastChild);
  }

  function renderOrderBook() {
    const el = $('#orderBook');
    if (!el) return;
    const bids = (depthData.bids || []).slice(0, 12);
    const asks = (depthData.asks || []).slice(0, 12).reverse();
    const maxQ = Math.max(
      ...bids.map(b => b[1]),
      ...asks.map(a => a[1]),
      0.0001
    );
    let html = '<div class="ob-asks">';
    asks.forEach(([p, q]) => {
      const pct = (q / maxQ) * 100;
      html += `<div class="ob-row ask"><span class="ob-bar" style="width:${pct}%"></span><span class="ob-p">${fmt(p)}</span><span class="ob-q">${fmtVol(q)}</span></div>`;
    });
    html += '</div><div class="ob-spread"></div><div class="ob-bids">';
    bids.forEach(([p, q]) => {
      const pct = (q / maxQ) * 100;
      html += `<div class="ob-row bid"><span class="ob-bar" style="width:${pct}%"></span><span class="ob-p">${fmt(p)}</span><span class="ob-q">${fmtVol(q)}</span></div>`;
    });
    html += '</div>';
    el.innerHTML = html;
  }

  function renderFootprint() {
    const el = $('#footprintPanel');
    if (!el) return;
    const levels = Object.entries(footprint)
      .map(([p, v]) => ({ p: +p, buy: v.buy, sell: v.sell, delta: v.buy - v.sell }))
      .sort((a, b) => b.p - a.p)
      .slice(0, 14);
    if (!levels.length) {
      el.innerHTML = '<div class="muted">Waiting for trades…</div>';
      return;
    }
    el.innerHTML = levels.map(l =>
      `<div class="fp-row">
        <span class="fp-p">${fmt(l.p)}</span>
        <span class="fp-b">${fmtVol(l.buy)}</span>
        <span class="fp-d" style="color:${l.delta >= 0 ? '#10b981' : '#ef4444'}">${fmtVol(l.delta)}</span>
        <span class="fp-s">${fmtVol(l.sell)}</span>
      </div>`
    ).join('');
  }

  function updatePrice(price) {
    $('#lastPrice').textContent = fmt(price);
  }

  async function refreshTicker(symbol) {
    const t = await DataFeed.fetch24hTicker(symbol);
    if (!t) return;
    const chg = parseFloat(t.priceChangePercent);
    const el = $('#priceChange');
    el.textContent = (chg >= 0 ? '+' : '') + chg.toFixed(2) + '%';
    el.className = 'change ' + (chg >= 0 ? 'up' : 'down');
    updatePrice(+t.lastPrice);
  }

  async function refreshFunding(symbol) {
    const p = await DataFeed.fetchPremiumIndex(symbol);
    if (p && p.lastFundingRate) {
      $('#fundingVal').textContent = (parseFloat(p.lastFundingRate) * 100).toFixed(4) + '%';
    } else {
      $('#fundingVal').textContent = '—';
    }
  }

  function updateMetrics() {
    $('#cvdVal').textContent = fmtVol(cvd);
    $('#cvdVal').style.color = cvd >= 0 ? '#10b981' : '#ef4444';
    $('#multiCvdVal') && ($('#multiCvdVal').textContent = fmtVol(multiCvd));
    if ($('#multiCvdVal')) $('#multiCvdVal').style.color = multiCvd >= 0 ? '#10b981' : '#ef4444';
    $('#deltaVal').textContent = fmtVol(lastDelta);
    $('#deltaVal').style.color = lastDelta >= 0 ? '#10b981' : '#ef4444';

    if (bars.length > 20) {
      const closes = bars.map(b => b.close);
      const highs = bars.map(b => b.high);
      const lows = bars.map(b => b.low);
      const rsi = Indicators.rsi(closes, 14);
      const atr = Indicators.atr(highs, lows, closes, 14);
      const atrPct = Indicators.atrPercentile(atr, 50);
      const i = bars.length - 1;
      if (rsi[i] != null) $('#rsiVal').textContent = rsi[i].toFixed(1);
      if (atr[i] != null) $('#atrVal').textContent = fmt(atr[i]);
      if (atrPct[i] != null && $('#atrPctVal')) $('#atrPctVal').textContent = atrPct[i].toFixed(0);
      const vols = bars.map(b => b.volume);
      const avg = vols.slice(-21, -1).reduce((a, b) => a + b, 0) / 20;
      if (avg) {
        const pct = ((vols[i] / avg) - 1) * 100;
        $('#volDelta').textContent = (pct >= 0 ? '+' : '') + pct.toFixed(0) + '%';
      }
      const session = Indicators.sessionFromHour(new Date().getUTCHours());
      if ($('#sessionVal')) $('#sessionVal').textContent = session;
    }
  }

  function clearPriceLines() {
    priceLines.forEach(pl => { try { candleSeries.removePriceLine(pl); } catch (_) {} });
    priceLines = [];
  }

  function drawSignalLines(sig) {
    clearPriceLines();
    if (!sig || !candleSeries) return;
    const make = (price, color, title) => {
      priceLines.push(candleSeries.createPriceLine({
        price, color, lineWidth: 1,
        lineStyle: LightweightCharts.LineStyle.Dashed,
        axisLabelVisible: true, title
      }));
    };
    make(sig.entry, '#22d3ee', 'Entry');
    make(sig.stopLoss, '#ef4444', 'SL');
    make(sig.takeProfit, '#10b981', 'TP');
  }

  function runSignalEngine() {
    const live = {
      symbol: DataFeed.getSymbol(),
      timeframe: DataFeed.getInterval(),
      cvd, lastDelta, multiCvdDelta: multiCvd,
      lastPrice: bars.length ? bars[bars.length - 1].close : 0
    };
    const sig = SignalEngine.analyze(bars, live, higherBars);
    if (!sig) return;

    if (activeSignal && activeSignal.status === 'OPEN') {
      if (activeSignal.side === sig.side) return;
      if (sig.confidence < activeSignal.confidence + 0.1) return;
    }

    activeSignal = sig;
    MLAdapter.logSignal(sig);
    const riskPct = parseFloat($('#riskPct').value) || 1;
    PaperLedger.openTrade(sig, riskPct);
    renderActiveSignal(sig);
    renderSignalTable();
    updateMLStats();
    updatePaperStats();
    notify(`New ${sig.side} signal on ${sig.symbol} @ ${sig.entry}`);
    Alerts.signalAlert(sig);
  }

  function manageActiveSignal(price) {
    if (!activeSignal || activeSignal.status !== 'OPEN') return;
    const result = SignalEngine.managePosition(activeSignal, price, bars);
    if (result.action === 'CLOSE') {
      activeSignal.status = result.outcome === 'win' ? 'HIT_TP' : (result.outcome === 'loss' ? 'HIT_SL' : 'CLOSED');
      activeSignal.outcome = result.outcome;
      MLAdapter.recordOutcome(activeSignal.id, result.outcome || 'loss', price);
      PaperLedger.closeTrade(activeSignal.id, price, result.outcome || 'loss');
      renderActiveSignal(activeSignal);
      renderSignalTable();
      updateMLStats();
      updatePaperStats();
      notify(`Signal closed: ${result.reason}`);
    }
  }

  function renderActiveSignal(sig) {
    const el = $('#activeSignal');
    if (!sig) {
      el.className = 'signal-card empty';
      el.innerHTML = '<div class="signal-placeholder">Waiting for confluence…</div>';
      $('#signalConfidence').textContent = '—';
      $('#signalConfidence').className = 'badge';
      clearPriceLines();
      return;
    }

    const confPct = Math.round(sig.confidence * 100);
    let confClass = 'low';
    if (confPct >= 75) confClass = 'high';
    else if (confPct >= 60) confClass = 'med';
    $('#signalConfidence').textContent = confPct + '%';
    $('#signalConfidence').className = 'badge ' + confClass;

    const manage = SignalEngine.managePosition(sig, bars.length ? bars[bars.length - 1].close : sig.entry, bars);
    const actionColor = manage.action === 'CLOSE' ? 'var(--red)' :
      manage.action === 'CAUTION' ? 'var(--yellow)' : 'var(--green)';

    el.className = 'signal-card ' + sig.side.toLowerCase();
    el.innerHTML = `
      <div class="signal-side ${sig.side.toLowerCase()}">${sig.side} ${sig.symbol}</div>
      <div class="signal-levels">
        <div class="level"><span>Entry</span>${fmt(sig.entry)}</div>
        <div class="level"><span>Stop Loss</span>${fmt(sig.stopLoss)}</div>
        <div class="level"><span>Take Profit</span>${fmt(sig.takeProfit)}</div>
        <div class="level"><span>ATR</span>${fmt(sig.atr)}</div>
      </div>
      <div class="mgmt-row">
        <strong style="color:${actionColor}">${manage.action}</strong>
        <span style="color:var(--text-dim)"> — ${manage.reason || ''}</span>
      </div>
      <div class="signal-reasons">${sig.reasons.map(r => '• ' + r).join('<br>')}</div>
      <div class="signal-actions">
        <button class="btn-sm success" data-act="win">Mark Win</button>
        <button class="btn-sm danger" data-act="loss">Mark Loss</button>
        <button class="btn-sm" data-act="dismiss">Dismiss</button>
      </div>
    `;

    el.querySelector('[data-act="win"]').onclick = () => {
      MLAdapter.recordOutcome(sig.id, 'win');
      PaperLedger.closeTrade(sig.id, bars.length ? bars[bars.length - 1].close : sig.entry, 'win');
      sig.outcome = 'win'; sig.status = 'HIT_TP';
      activeSignal = null;
      renderActiveSignal(null);
      renderSignalTable();
      updateMLStats();
      updatePaperStats();
    };
    el.querySelector('[data-act="loss"]').onclick = () => {
      MLAdapter.recordOutcome(sig.id, 'loss');
      PaperLedger.closeTrade(sig.id, bars.length ? bars[bars.length - 1].close : sig.entry, 'loss');
      sig.outcome = 'loss'; sig.status = 'HIT_SL';
      activeSignal = null;
      renderActiveSignal(null);
      renderSignalTable();
      updateMLStats();
      updatePaperStats();
    };
    el.querySelector('[data-act="dismiss"]').onclick = () => {
      activeSignal = null;
      renderActiveSignal(null);
    };

    drawSignalLines(sig);
    updatePositionSize(sig);
  }

  function updatePositionSize(sig) {
    const equity = parseFloat($('#equity').value) || 10000;
    const riskPct = parseFloat($('#riskPct').value) || 1;
    const riskAmt = equity * (riskPct / 100);
    const slDist = Math.abs(sig.entry - sig.stopLoss);
    if (slDist <= 0) { $('#positionSize').textContent = 'Position: —'; return; }
    const qty = riskAmt / slDist;
    $('#positionSize').textContent = `Position: ${qty.toFixed(4)} (~${(qty * sig.entry).toFixed(0)} USDT)`;
  }

  function renderSignalTable() {
    const tbody = $('#signalBody');
    const list = MLAdapter.getHistory().slice(0, 40);
    tbody.innerHTML = list.map(s => `
      <tr>
        <td>${new Date(s.time).toLocaleTimeString()}</td>
        <td>${s.symbol}</td>
        <td class="side-${s.side.toLowerCase()}">${s.side}</td>
        <td>${fmt(s.entry)}</td>
        <td>${fmt(s.stopLoss)}</td>
        <td>${fmt(s.takeProfit)}</td>
        <td>${Math.round(s.confidence * 100)}%</td>
        <td>${s.outcome || s.status || '—'}${s.autoLabeled ? ' ⚡' : ''}</td>
        <td>
          ${!s.outcome ? `
            <button class="btn-sm success" data-id="${s.id}" data-o="win">W</button>
            <button class="btn-sm danger" data-id="${s.id}" data-o="loss">L</button>
          ` : ''}
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('[data-o]').forEach(btn => {
      btn.onclick = () => {
        MLAdapter.recordOutcome(btn.dataset.id, btn.dataset.o);
        renderSignalTable();
        updateMLStats();
      };
    });
  }

  function updateMLStats() {
    const st = MLAdapter.getStats();
    $('#sigCount').textContent = st.totalLogged;
    $('#winRate').textContent = st.winRate != null ? (st.winRate * 100).toFixed(1) + '%' : '—';
    $('#expectancy').textContent = st.expectancy != null ? st.expectancy.toFixed(2) + 'R' : '—';
    if ($('#autoLabelCount')) $('#autoLabelCount').textContent = st.autoLabeled || 0;
  }

  function updatePaperStats() {
    const st = PaperLedger.getStats();
    if ($('#paperEquity')) $('#paperEquity').textContent = st.equity.toFixed(0);
    if ($('#paperPnl')) {
      $('#paperPnl').textContent = (st.totalPnl >= 0 ? '+' : '') + st.totalPnl.toFixed(0);
      $('#paperPnl').style.color = st.totalPnl >= 0 ? 'var(--green)' : 'var(--red)';
    }
    if ($('#paperDD')) $('#paperDD').textContent = st.maxDD.toFixed(1) + '%';
    if ($('#paperWR')) $('#paperWR').textContent = st.winRate != null ? (st.winRate * 100).toFixed(0) + '%' : '—';
    updateEquityChart();
  }

  function notify(msg) {
    if (Notification.permission === 'granted') {
      new Notification('Aether Terminal', { body: msg });
    }
  }

  async function runBacktest() {
    const btn = $('#btnBacktest');
    if (btn) btn.disabled = true;
    try {
      const result = Backtest.run(bars, {
        symbol: DataFeed.getSymbol(),
        timeframe: DataFeed.getInterval(),
        startEquity: parseFloat($('#equity').value) || 10000,
        riskPct: parseFloat($('#riskPct').value) || 1
      });
      const el = $('#backtestResult');
      if (el) {
        el.innerHTML = `
          <div>Trades: <strong>${result.tradeCount}</strong></div>
          <div>Win rate: <strong>${result.winRate != null ? (result.winRate * 100).toFixed(1) + '%' : '—'}</strong></div>
          <div>PnL: <strong style="color:${result.totalPnl >= 0 ? 'var(--green)' : 'var(--red)'}">${result.totalPnl.toFixed(0)}</strong></div>
          <div>Max DD: <strong>${result.maxDD}%</strong></div>
          <div>Final equity: <strong>${result.equity.toFixed(0)}</strong></div>
        `;
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function bindUI() {
    $('#symbolSelect').addEventListener('change', async (e) => {
      const sym = e.target.value;
      DataFeed.disconnect();
      await loadHistory(sym, DataFeed.getInterval());
      DataFeed.connect(sym, DataFeed.getInterval());
      refreshTicker(sym);
      refreshFunding(sym);
      activeSignal = null;
      renderActiveSignal(null);
      cvd = 0; multiCvd = 0; footprint = {};
    });

    $$('#tfGroup .tf-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        $$('#tfGroup .tf-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const tf = btn.dataset.tf;
        DataFeed.disconnect();
        await loadHistory(DataFeed.getSymbol(), tf);
        DataFeed.connect(DataFeed.getSymbol(), tf);
        activeSignal = null;
        renderActiveSignal(null);
      });
    });

    $('#btnReconnect').onclick = () => {
      DataFeed.disconnect();
      DataFeed.connect(DataFeed.getSymbol(), DataFeed.getInterval());
    };

    $('#btnTheme').onclick = () => {
      darkTheme = !darkTheme;
      document.documentElement.style.setProperty('--bg-deep', darkTheme ? '#0a0e17' : '#f1f5f9');
      document.documentElement.style.setProperty('--bg-panel', darkTheme ? '#111827' : '#ffffff');
      document.documentElement.style.setProperty('--bg-elevated', darkTheme ? '#1a2332' : '#e2e8f0');
      document.documentElement.style.setProperty('--border', darkTheme ? '#1f2a3c' : '#cbd5e1');
      document.documentElement.style.setProperty('--text', darkTheme ? '#e2e8f0' : '#0f172a');
      document.documentElement.style.setProperty('--text-dim', darkTheme ? '#94a3b8' : '#64748b');
      if (chart) {
        chart.applyOptions({
          layout: {
            background: { type: 'solid', color: darkTheme ? '#0a0e17' : '#f1f5f9' },
            textColor: darkTheme ? '#94a3b8' : '#475569'
          }
        });
      }
    };

    $('#btnClearLog').onclick = () => {
      if (confirm('Clear all signal history and ML memory?')) {
        MLAdapter.clearHistory();
        renderSignalTable();
        updateMLStats();
      }
    };

    $('#btnExportLog').onclick = () => {
      const data = JSON.stringify(MLAdapter.getHistory(), null, 2);
      const blob = new Blob([data], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `aether-signals-${Date.now()}.json`;
      a.click();
    };

    $('#equity').oninput = $('#riskPct').oninput = () => {
      if (activeSignal) updatePositionSize(activeSignal);
      PaperLedger.setStartingEquity(parseFloat($('#equity').value) || 10000);
    };

    if ($('#btnBacktest')) $('#btnBacktest').onclick = runBacktest;

    if ($('#btnSaveWebhook')) {
      $('#btnSaveWebhook').onclick = () => {
        Alerts.setConfig({
          webhookUrl: $('#webhookUrl').value.trim(),
          enabled: $('#webhookEnabled').checked
        });
        alert('Webhook settings saved');
      };
    }

    if ($('#optMTF')) {
      const applyOpts = () => {
        SignalEngine.setOptions({
          requireMTF: $('#optMTF').checked,
          filterLowVol: $('#optLowVol').checked,
          filterSession: $('#optSession').checked
        });
      };
      $('#optMTF').onchange = applyOpts;
      $('#optLowVol').onchange = applyOpts;
      $('#optSession').onchange = applyOpts;
      applyOpts();
    }

    if ($('#btnResetPaper')) {
      $('#btnResetPaper').onclick = () => {
        if (confirm('Reset paper ledger?')) {
          PaperLedger.reset(parseFloat($('#equity').value) || 10000);
          updatePaperStats();
        }
      };
    }

    DataFeed.on('kline', onKline);
    DataFeed.on('trade', onTrade);
    DataFeed.on('bybitTrade', onBybitTrade);
    DataFeed.on('depth', onDepth);
    DataFeed.on('status', (s) => {
      const dot = $('#connStatus');
      dot.className = 'dot ' + (s.connected ? 'online' : 'offline');
    });
  }

  async function boot() {
    initChart();
    initEquityChart();
    bindUI();
    renderSignalTable();
    updateMLStats();
    updatePaperStats();

    const acfg = Alerts.getConfig();
    if ($('#webhookUrl')) $('#webhookUrl').value = acfg.webhookUrl || '';
    if ($('#webhookEnabled')) $('#webhookEnabled').checked = !!acfg.enabled;

    if (Notification.permission === 'default') Notification.requestPermission();

    const symbol = $('#symbolSelect').value;
    const interval = '5m';
    await loadHistory(symbol, interval);
    DataFeed.connect(symbol, interval);
    refreshTicker(symbol);
    refreshFunding(symbol);

    setInterval(() => refreshFunding(DataFeed.getSymbol()), 60_000);
    setInterval(() => refreshTicker(DataFeed.getSymbol()), 30_000);

    // Periodic auto-label
    setInterval(() => {
      if (bars.length) {
        const n = MLAdapter.autoLabelOpen(bars[bars.length - 1].close);
        if (n > 0) {
          renderSignalTable();
          updateMLStats();
          updatePaperStats();
        }
      }
    }, 15_000);
  }

  boot();
})();
