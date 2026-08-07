/**
 * Paper trading ledger + equity curve
 */
const PaperLedger = (() => {
  const KEY = 'aether_paper_ledger_v1';
  let equity = 10000;
  let peak = 10000;
  let trades = [];
  let equityCurve = [{ t: Date.now(), e: 10000 }];

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const d = JSON.parse(raw);
        equity = d.equity ?? 10000;
        peak = d.peak ?? equity;
        trades = d.trades || [];
        equityCurve = d.equityCurve || [{ t: Date.now(), e: equity }];
      }
    } catch (_) {}
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ equity, peak, trades, equityCurve }));
    } catch (_) {}
  }

  function setStartingEquity(v) {
    equity = v;
    peak = v;
    equityCurve = [{ t: Date.now(), e: v }];
    save();
  }

  function openTrade(signal, riskPct) {
    const riskAmt = equity * (riskPct / 100);
    const slDist = Math.abs(signal.entry - signal.stopLoss);
    if (slDist <= 0) return null;
    const qty = riskAmt / slDist;
    const trade = {
      id: signal.id,
      symbol: signal.symbol,
      side: signal.side,
      entry: signal.entry,
      stopLoss: signal.stopLoss,
      takeProfit: signal.takeProfit,
      qty,
      riskAmt,
      openTime: Date.now(),
      status: 'OPEN'
    };
    trades.push(trade);
    save();
    return trade;
  }

  function closeTrade(signalId, exitPrice, outcome) {
    const t = trades.find(x => x.id === signalId && x.status === 'OPEN');
    if (!t) return null;
    const dir = t.side === 'BUY' ? 1 : -1;
    const pnl = dir * (exitPrice - t.entry) * t.qty;
    t.exitPrice = exitPrice;
    t.pnl = +pnl.toFixed(2);
    t.outcome = outcome;
    t.status = 'CLOSED';
    t.closeTime = Date.now();
    equity += pnl;
    if (equity > peak) peak = equity;
    equityCurve.push({ t: Date.now(), e: +equity.toFixed(2) });
    if (equityCurve.length > 500) equityCurve = equityCurve.slice(-500);
    save();
    return t;
  }

  function getStats() {
    const closed = trades.filter(t => t.status === 'CLOSED');
    const wins = closed.filter(t => t.pnl > 0).length;
    const totalPnl = closed.reduce((s, t) => s + (t.pnl || 0), 0);
    const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
    return {
      equity: +equity.toFixed(2),
      peak: +peak.toFixed(2),
      openCount: trades.filter(t => t.status === 'OPEN').length,
      closedCount: closed.length,
      wins,
      winRate: closed.length ? wins / closed.length : null,
      totalPnl: +totalPnl.toFixed(2),
      maxDD: +dd.toFixed(2),
      equityCurve: [...equityCurve]
    };
  }

  function getTrades() { return [...trades].reverse(); }

  function reset(startEquity = 10000) {
    equity = startEquity;
    peak = startEquity;
    trades = [];
    equityCurve = [{ t: Date.now(), e: startEquity }];
    save();
  }

  load();
  return { openTrade, closeTrade, getStats, getTrades, setStartingEquity, reset };
})();
