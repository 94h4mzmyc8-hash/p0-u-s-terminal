/**
 * Technical Indicators — pure JS, no deps
 */
const Indicators = (() => {
  function sma(values, period) {
    const out = new Array(values.length).fill(null);
    if (values.length < period) return out;
    let sum = 0;
    for (let i = 0; i < period; i++) sum += values[i];
    out[period - 1] = sum / period;
    for (let i = period; i < values.length; i++) {
      sum += values[i] - values[i - period];
      out[i] = sum / period;
    }
    return out;
  }

  function ema(values, period) {
    const out = new Array(values.length).fill(null);
    if (values.length < period) return out;
    const k = 2 / (period + 1);
    let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
    out[period - 1] = prev;
    for (let i = period; i < values.length; i++) {
      prev = values[i] * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  }

  function rsi(closes, period = 14) {
    const out = new Array(closes.length).fill(null);
    if (closes.length < period + 1) return out;
    let gains = 0, losses = 0;
    for (let i = 1; i <= period; i++) {
      const d = closes[i] - closes[i - 1];
      if (d >= 0) gains += d; else losses -= d;
    }
    let avgGain = gains / period;
    let avgLoss = losses / period;
    out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    for (let i = period + 1; i < closes.length; i++) {
      const d = closes[i] - closes[i - 1];
      const g = d > 0 ? d : 0;
      const l = d < 0 ? -d : 0;
      avgGain = (avgGain * (period - 1) + g) / period;
      avgLoss = (avgLoss * (period - 1) + l) / period;
      out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
    return out;
  }

  function atr(highs, lows, closes, period = 14) {
    const tr = [];
    for (let i = 0; i < closes.length; i++) {
      if (i === 0) {
        tr.push(highs[i] - lows[i]);
      } else {
        tr.push(Math.max(
          highs[i] - lows[i],
          Math.abs(highs[i] - closes[i - 1]),
          Math.abs(lows[i] - closes[i - 1])
        ));
      }
    }
    return ema(tr, period);
  }

  function macd(closes, fast = 12, slow = 26, signal = 9) {
    const emaFast = ema(closes, fast);
    const emaSlow = ema(closes, slow);
    const macdLine = closes.map((_, i) =>
      emaFast[i] != null && emaSlow[i] != null ? emaFast[i] - emaSlow[i] : null
    );
    const signalLine = ema(macdLine.map(v => v ?? 0), signal);
    const hist = macdLine.map((v, i) =>
      v != null && signalLine[i] != null ? v - signalLine[i] : null
    );
    return { macd: macdLine, signal: signalLine, hist };
  }

  function bollinger(closes, period = 20, mult = 2) {
    const mid = sma(closes, period);
    const upper = [], lower = [];
    for (let i = 0; i < closes.length; i++) {
      if (mid[i] == null) {
        upper.push(null); lower.push(null);
        continue;
      }
      let sumSq = 0;
      for (let j = i - period + 1; j <= i; j++) {
        sumSq += (closes[j] - mid[i]) ** 2;
      }
      const std = Math.sqrt(sumSq / period);
      upper.push(mid[i] + mult * std);
      lower.push(mid[i] - mult * std);
    }
    return { mid, upper, lower };
  }

  function cvdFromBars(bars) {
    let cvd = 0;
    return bars.map(b => {
      let delta;
      if (b.buyVol != null && b.volume != null) {
        delta = b.buyVol - (b.volume - b.buyVol);
      } else {
        delta = b.close >= b.open ? b.volume : -b.volume;
      }
      cvd += delta;
      return cvd;
    });
  }

  function atrPercentile(atrArr, lookback = 50) {
    const out = new Array(atrArr.length).fill(null);
    for (let i = 0; i < atrArr.length; i++) {
      if (atrArr[i] == null) continue;
      const start = Math.max(0, i - lookback + 1);
      const window = atrArr.slice(start, i + 1).filter(v => v != null);
      if (window.length < 5) continue;
      const sorted = [...window].sort((a, b) => a - b);
      const rank = sorted.findIndex(v => v >= atrArr[i]);
      out[i] = (rank / (sorted.length - 1)) * 100;
    }
    return out;
  }

  function sessionFromHour(utcHour) {
    if (utcHour >= 0 && utcHour < 8) return 'ASIA';
    if (utcHour >= 7 && utcHour < 16) return 'LONDON';
    if (utcHour >= 12 && utcHour < 21) return 'NY';
    return 'OFF';
  }

  return { sma, ema, rsi, atr, macd, bollinger, cvdFromBars, atrPercentile, sessionFromHour };
})();
