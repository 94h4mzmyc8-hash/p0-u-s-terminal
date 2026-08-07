/**
 * Signal Engine — multi-factor confluence + MTF + session/regime filters
 */
const SignalEngine = (() => {
  let weights = {
    rsi: 1.0,
    macd: 1.2,
    emaTrend: 1.3,
    bollinger: 0.9,
    volumeSpike: 1.1,
    delta: 1.4,
    cvdDiv: 1.2
  };

  const RISK_REWARD = 2.0;
  let MIN_CONFIDENCE = 0.55;
  let requireMTF = true;
  let filterSession = false;
  let filterLowVol = true;

  function setWeights(newWeights) {
    weights = { ...weights, ...newWeights };
  }
  function getWeights() { return { ...weights }; }
  function setOptions(opts) {
    if (opts.minConfidence != null) MIN_CONFIDENCE = opts.minConfidence;
    if (opts.requireMTF != null) requireMTF = opts.requireMTF;
    if (opts.filterSession != null) filterSession = opts.filterSession;
    if (opts.filterLowVol != null) filterLowVol = opts.filterLowVol;
  }
  function getOptions() {
    return { minConfidence: MIN_CONFIDENCE, requireMTF, filterSession, filterLowVol, riskReward: RISK_REWARD };
  }

  function quickBias(bars) {
    if (!bars || bars.length < 30) return 0;
    const closes = bars.map(b => b.close);
    const rsiArr = Indicators.rsi(closes, 14);
    const { hist } = Indicators.macd(closes);
    const ema9 = Indicators.ema(closes, 9);
    const ema21 = Indicators.ema(closes, 21);
    const i = bars.length - 1;
    let score = 0;
    if (rsiArr[i] != null) {
      if (rsiArr[i] < 35) score += 1;
      else if (rsiArr[i] > 65) score -= 1;
      else if (rsiArr[i] > 50) score += 0.3;
      else score -= 0.3;
    }
    if (hist[i] != null && hist[i - 1] != null) {
      if (hist[i] > 0 && hist[i - 1] <= 0) score += 1;
      else if (hist[i] < 0 && hist[i - 1] >= 0) score -= 1;
      else if (hist[i] > 0) score += 0.4;
      else score -= 0.4;
    }
    if (ema9[i] && ema21[i]) {
      score += ema9[i] > ema21[i] ? 0.6 : -0.6;
    }
    return score;
  }

  function analyze(bars, live = {}, higherBars = null) {
    if (!bars || bars.length < 50) return null;

    const closes = bars.map(b => b.close);
    const highs = bars.map(b => b.high);
    const lows = bars.map(b => b.low);
    const volumes = bars.map(b => b.volume);

    const rsiArr = Indicators.rsi(closes, 14);
    const atrArr = Indicators.atr(highs, lows, closes, 14);
    const atrPct = Indicators.atrPercentile(atrArr, 50);
    const { hist } = Indicators.macd(closes);
    const ema9 = Indicators.ema(closes, 9);
    const ema21 = Indicators.ema(closes, 21);
    const ema50 = Indicators.ema(closes, 50);
    const bb = Indicators.bollinger(closes, 20, 2);
    const cvdArr = Indicators.cvdFromBars(bars);

    const i = bars.length - 1;
    const prev = i - 1;
    if (rsiArr[i] == null || atrArr[i] == null) return null;

    const price = closes[i];
    const atr = atrArr[i];
    const rsi = rsiArr[i];
    const reasons = [];
    let score = 0;
    let maxPossible = 0;

    // Volatility regime filter
    const volPct = atrPct[i];
    if (filterLowVol && volPct != null && volPct < 20) {
      return null; // skip dead markets
    }
    if (volPct != null && volPct > 85) {
      reasons.push(`High vol regime (ATR p${volPct.toFixed(0)})`);
    }

    // Session filter
    const utcHour = new Date().getUTCHours();
    const session = Indicators.sessionFromHour(utcHour);
    if (filterSession && session === 'OFF') return null;

    // 1. RSI
    maxPossible += weights.rsi;
    if (rsi < 32) {
      score += weights.rsi;
      reasons.push(`RSI oversold (${rsi.toFixed(1)})`);
    } else if (rsi > 68) {
      score -= weights.rsi;
      reasons.push(`RSI overbought (${rsi.toFixed(1)})`);
    } else if (rsi > 50 && rsi < 60) {
      score += weights.rsi * 0.3;
    } else if (rsi < 50 && rsi > 40) {
      score -= weights.rsi * 0.3;
    }

    // 2. MACD
    maxPossible += weights.macd;
    if (hist[i] != null && hist[prev] != null) {
      if (hist[i] > 0 && hist[prev] <= 0) {
        score += weights.macd;
        reasons.push('MACD histogram crossed bullish');
      } else if (hist[i] < 0 && hist[prev] >= 0) {
        score -= weights.macd;
        reasons.push('MACD histogram crossed bearish');
      } else if (hist[i] > hist[prev] && hist[i] > 0) {
        score += weights.macd * 0.5;
        reasons.push('MACD momentum rising');
      } else if (hist[i] < hist[prev] && hist[i] < 0) {
        score -= weights.macd * 0.5;
        reasons.push('MACD momentum falling');
      }
    }

    // 3. EMA trend
    maxPossible += weights.emaTrend;
    if (ema9[i] && ema21[i] && ema50[i]) {
      if (ema9[i] > ema21[i] && ema21[i] > ema50[i] && price > ema9[i]) {
        score += weights.emaTrend;
        reasons.push('Bullish EMA stack (9>21>50)');
      } else if (ema9[i] < ema21[i] && ema21[i] < ema50[i] && price < ema9[i]) {
        score -= weights.emaTrend;
        reasons.push('Bearish EMA stack (9<21<50)');
      } else if (ema9[i] > ema21[i]) {
        score += weights.emaTrend * 0.4;
      } else {
        score -= weights.emaTrend * 0.4;
      }
    }

    // 4. Bollinger
    maxPossible += weights.bollinger;
    if (bb.lower[i] && bb.upper[i]) {
      if (price <= bb.lower[i] * 1.002) {
        score += weights.bollinger;
        reasons.push('Price at/near lower Bollinger');
      } else if (price >= bb.upper[i] * 0.998) {
        score -= weights.bollinger;
        reasons.push('Price at/near upper Bollinger');
      }
    }

    // 5. Volume spike
    maxPossible += weights.volumeSpike;
    const volSma = Indicators.sma(volumes, 20);
    if (volSma[i] && volumes[i] > volSma[i] * 1.8) {
      const dir = closes[i] >= closes[prev] ? 1 : -1;
      score += weights.volumeSpike * dir;
      reasons.push(`Volume spike ${((volumes[i] / volSma[i]) * 100).toFixed(0)}% of avg`);
    }

    // 6. Delta
    maxPossible += weights.delta;
    if (live.lastDelta != null) {
      if (live.lastDelta > 0 && Math.abs(live.lastDelta) > (volumes[i] || 1) * 0.15) {
        score += weights.delta * 0.8;
        reasons.push('Positive aggressive delta');
      } else if (live.lastDelta < 0 && Math.abs(live.lastDelta) > (volumes[i] || 1) * 0.15) {
        score -= weights.delta * 0.8;
        reasons.push('Negative aggressive delta');
      }
    }
    if (live.multiCvdDelta != null && Math.abs(live.multiCvdDelta) > 0) {
      const dir = live.multiCvdDelta > 0 ? 1 : -1;
      score += weights.delta * 0.3 * dir;
      reasons.push(`Multi-exchange CVD ${dir > 0 ? 'bullish' : 'bearish'}`);
    }

    // 7. CVD divergence
    maxPossible += weights.cvdDiv;
    if (cvdArr.length > 10) {
      const priceChg = closes[i] - closes[i - 5];
      const cvdChg = cvdArr[i] - cvdArr[i - 5];
      if (priceChg < 0 && cvdChg > 0) {
        score += weights.cvdDiv;
        reasons.push('Bullish CVD divergence');
      } else if (priceChg > 0 && cvdChg < 0) {
        score -= weights.cvdDiv;
        reasons.push('Bearish CVD divergence');
      }
    }

    // Multi-timeframe filter
    let mtfOk = true;
    if (requireMTF && higherBars && higherBars.length >= 30) {
      const hBias = quickBias(higherBars);
      const side = score > 0 ? 1 : -1;
      if (side > 0 && hBias < -0.5) mtfOk = false;
      if (side < 0 && hBias > 0.5) mtfOk = false;
      if (mtfOk && Math.abs(hBias) > 0.5) {
        reasons.push(`MTF aligned (${hBias > 0 ? 'bull' : 'bear'} higher TF)`);
        score += 0.3 * Math.sign(hBias) * Math.sign(score);
      } else if (!mtfOk) {
        return null;
      }
    }

    const confidence = Math.min(1, Math.abs(score) / (maxPossible * 0.7));
    if (confidence < MIN_CONFIDENCE || reasons.length < 2) return null;

    const side = score > 0 ? 'BUY' : 'SELL';
    const slDist = atr * 1.5;
    const tpDist = atr * 1.5 * RISK_REWARD;
    const entry = price;
    const stopLoss = side === 'BUY' ? entry - slDist : entry + slDist;
    const takeProfit = side === 'BUY' ? entry + tpDist : entry - tpDist;

    return {
      id: `sig_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      time: Date.now(),
      symbol: live.symbol || 'UNKNOWN',
      timeframe: live.timeframe || '5m',
      side,
      entry: +entry.toFixed(price > 100 ? 2 : 4),
      stopLoss: +stopLoss.toFixed(price > 100 ? 2 : 4),
      takeProfit: +takeProfit.toFixed(price > 100 ? 2 : 4),
      atr: +atr.toFixed(price > 100 ? 2 : 4),
      confidence: +confidence.toFixed(3),
      score: +score.toFixed(3),
      reasons,
      rsi: +rsi.toFixed(1),
      session,
      atrPercentile: volPct != null ? +volPct.toFixed(1) : null,
      status: 'OPEN',
      outcome: null,
      features: {
        rsi, atr, macdHist: hist[i], emaSpread: ema9[i] - ema21[i],
        volRatio: volSma[i] ? volumes[i] / volSma[i] : 1,
        delta: live.lastDelta || 0,
        atrPercentile: volPct
      }
    };
  }

  function managePosition(signal, currentPrice, bars) {
    if (!signal || signal.status !== 'OPEN') return { action: 'NONE' };

    const { side, entry, stopLoss, takeProfit } = signal;
    const pnlPct = side === 'BUY'
      ? (currentPrice - entry) / entry
      : (entry - currentPrice) / entry;

    if (side === 'BUY' && currentPrice <= stopLoss) return { action: 'CLOSE', reason: 'Stop loss hit', outcome: 'loss' };
    if (side === 'SELL' && currentPrice >= stopLoss) return { action: 'CLOSE', reason: 'Stop loss hit', outcome: 'loss' };
    if (side === 'BUY' && currentPrice >= takeProfit) return { action: 'CLOSE', reason: 'Take profit hit', outcome: 'win' };
    if (side === 'SELL' && currentPrice <= takeProfit) return { action: 'CLOSE', reason: 'Take profit hit', outcome: 'win' };

    if (pnlPct > 0.015) return { action: 'HOLD', reason: 'In profit — trail or hold for target' };
    if (pnlPct < -0.008) return { action: 'CAUTION', reason: 'Approaching stop — consider reducing' };

    const fresh = analyze(bars, { symbol: signal.symbol, timeframe: signal.timeframe });
    if (fresh && fresh.side !== side && fresh.confidence > 0.7) {
      return { action: 'CLOSE', reason: 'Opposite high-confidence signal', outcome: null };
    }

    return { action: 'HOLD', reason: 'Structure intact' };
  }

  return { analyze, managePosition, setWeights, getWeights, setOptions, getOptions, quickBias, RISK_REWARD };
})();
