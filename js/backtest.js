/**
 * Historical backtest on the same signal engine
 */
const Backtest = (() => {
  function run(bars, options = {}) {
    const lookback = options.lookback || 50;
    const results = [];
    let equity = options.startEquity || 10000;
    const riskPct = options.riskPct || 1;
    const curve = [{ i: 0, e: equity }];
    let open = null;

    for (let i = lookback; i < bars.length; i++) {
      const slice = bars.slice(0, i + 1);
      const price = bars[i].close;

      // Manage open
      if (open) {
        const m = SignalEngine.managePosition(open, price, slice);
        if (m.action === 'CLOSE') {
          const dir = open.side === 'BUY' ? 1 : -1;
          const pnlPct = dir * (price - open.entry) / open.entry;
          const riskAmt = equity * (riskPct / 100);
          const rMult = open.side === 'BUY'
            ? (price - open.entry) / (open.entry - open.stopLoss)
            : (open.entry - price) / (open.stopLoss - open.entry);
          const pnl = riskAmt * (rMult || (m.outcome === 'win' ? 2 : -1));
          equity += pnl;
          results.push({
            ...open,
            exit: price,
            outcome: m.outcome || (pnl > 0 ? 'win' : 'loss'),
            pnl: +pnl.toFixed(2),
            barIndex: i
          });
          open = null;
          curve.push({ i, e: +equity.toFixed(2) });
        }
      }

      // New signal only if flat
      if (!open && bars[i].closed !== false) {
        const sig = SignalEngine.analyze(slice, {
          symbol: options.symbol || 'BTCUSDT',
          timeframe: options.timeframe || '5m'
        });
        if (sig) {
          open = { ...sig, barIndex: i };
        }
      }
    }

    // Close leftover at last price
    if (open) {
      const price = bars[bars.length - 1].close;
      const dir = open.side === 'BUY' ? 1 : -1;
      const riskAmt = equity * (riskPct / 100);
      const rMult = open.side === 'BUY'
        ? (price - open.entry) / (open.entry - open.stopLoss)
        : (open.entry - price) / (open.stopLoss - open.entry);
      const pnl = riskAmt * (isFinite(rMult) ? rMult : 0);
      equity += pnl;
      results.push({
        ...open,
        exit: price,
        outcome: pnl >= 0 ? 'win' : 'loss',
        pnl: +pnl.toFixed(2),
        barIndex: bars.length - 1
      });
      curve.push({ i: bars.length - 1, e: +equity.toFixed(2) });
    }

    const wins = results.filter(r => r.outcome === 'win').length;
    const total = results.length;
    const totalPnl = results.reduce((s, r) => s + (r.pnl || 0), 0);
    let peak = options.startEquity || 10000;
    let maxDD = 0;
    curve.forEach(c => {
      if (c.e > peak) peak = c.e;
      const dd = (peak - c.e) / peak * 100;
      if (dd > maxDD) maxDD = dd;
    });

    return {
      trades: results,
      equity: +equity.toFixed(2),
      startEquity: options.startEquity || 10000,
      totalPnl: +totalPnl.toFixed(2),
      winRate: total ? wins / total : null,
      tradeCount: total,
      maxDD: +maxDD.toFixed(2),
      curve
    };
  }

  return { run };
})();
