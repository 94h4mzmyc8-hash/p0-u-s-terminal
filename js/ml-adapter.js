/**
 * Adaptive learning + auto-outcome labeling
 */
const MLAdapter = (() => {
  const STORAGE_KEY = 'aether_signal_history_v1';
  const WEIGHTS_KEY = 'aether_ml_weights_v1';
  const MAX_HISTORY = 800;

  let history = [];
  let weights = null;

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      history = raw ? JSON.parse(raw) : [];
      const w = localStorage.getItem(WEIGHTS_KEY);
      if (w) {
        weights = JSON.parse(w);
        SignalEngine.setWeights(weights);
      }
    } catch (e) {
      history = [];
    }
  }

  function save() {
    try {
      if (history.length > MAX_HISTORY) history = history.slice(-MAX_HISTORY);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
      if (weights) localStorage.setItem(WEIGHTS_KEY, JSON.stringify(weights));
    } catch (e) {}
  }

  function logSignal(signal) {
    history.push({ ...signal, loggedAt: Date.now() });
    save();
  }

  function recordOutcome(signalId, outcome, exitPrice = null) {
    const idx = history.findIndex(s => s.id === signalId);
    if (idx === -1) return false;
    history[idx].outcome = outcome;
    history[idx].status = outcome === 'win' ? 'HIT_TP' : 'HIT_SL';
    history[idx].exitPrice = exitPrice;
    history[idx].closedAt = Date.now();
    history[idx].autoLabeled = history[idx].autoLabeled || false;
    save();
    updateWeights();
    return true;
  }

  /** Auto-label open signals by checking current price vs SL/TP */
  function autoLabelOpen(currentPrice) {
    let labeled = 0;
    history.forEach(s => {
      if (s.outcome || s.status !== 'OPEN') return;
      const { side, stopLoss, takeProfit } = s;
      if (side === 'BUY') {
        if (currentPrice <= stopLoss) {
          s.outcome = 'loss'; s.status = 'HIT_SL'; s.exitPrice = currentPrice;
          s.closedAt = Date.now(); s.autoLabeled = true; labeled++;
        } else if (currentPrice >= takeProfit) {
          s.outcome = 'win'; s.status = 'HIT_TP'; s.exitPrice = currentPrice;
          s.closedAt = Date.now(); s.autoLabeled = true; labeled++;
        }
      } else {
        if (currentPrice >= stopLoss) {
          s.outcome = 'loss'; s.status = 'HIT_SL'; s.exitPrice = currentPrice;
          s.closedAt = Date.now(); s.autoLabeled = true; labeled++;
        } else if (currentPrice <= takeProfit) {
          s.outcome = 'win'; s.status = 'HIT_TP'; s.exitPrice = currentPrice;
          s.closedAt = Date.now(); s.autoLabeled = true; labeled++;
        }
      }
    });
    if (labeled > 0) {
      save();
      updateWeights();
    }
    return labeled;
  }

  function getHistory() {
    return [...history].reverse();
  }

  function getStats() {
    const closed = history.filter(s => s.outcome);
    const wins = closed.filter(s => s.outcome === 'win').length;
    const total = closed.length;
    const winRate = total ? wins / total : null;
    const expectancy = winRate != null ? winRate * 2 - (1 - winRate) * 1 : null;
    const autoCount = closed.filter(s => s.autoLabeled).length;
    return {
      totalLogged: history.length,
      closed: total,
      wins,
      winRate,
      expectancy,
      autoLabeled: autoCount
    };
  }

  function updateWeights() {
    const closed = history.filter(s => s.outcome && s.features);
    if (closed.length < 8) return;

    const current = SignalEngine.getWeights();
    const lr = 0.04;
    const deltas = {
      rsi: 0, macd: 0, emaTrend: 0, bollinger: 0,
      volumeSpike: 0, delta: 0, cvdDiv: 0
    };

    closed.slice(-50).forEach(s => {
      const reward = s.outcome === 'win' ? 1 : -0.7;
      const f = s.features;
      if (f.rsi < 35 || f.rsi > 65) deltas.rsi += reward * 0.3;
      if (Math.abs(f.macdHist || 0) > 0) deltas.macd += reward * 0.25;
      if (Math.abs(f.emaSpread || 0) > 0) deltas.emaTrend += reward * 0.3;
      if (f.volRatio > 1.5) deltas.volumeSpike += reward * 0.2;
      if (Math.abs(f.delta || 0) > 0) deltas.delta += reward * 0.35;
    });

    const next = {};
    Object.keys(current).forEach(k => {
      let w = current[k] + lr * (deltas[k] || 0);
      w = Math.max(0.4, Math.min(2.2, w));
      next[k] = +w.toFixed(3);
    });
    weights = next;
    SignalEngine.setWeights(next);
    save();
  }

  function clearHistory() {
    history = [];
    save();
  }

  load();
  return {
    logSignal,
    recordOutcome,
    autoLabelOpen,
    getHistory,
    getStats,
    clearHistory,
    updateWeights
  };
})();
