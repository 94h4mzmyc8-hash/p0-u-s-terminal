/**
 * Webhook / Telegram / Discord alert delivery
 */
const Alerts = (() => {
  const KEY = 'aether_alerts_cfg_v1';
  let cfg = { webhookUrl: '', enabled: false };

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) cfg = { ...cfg, ...JSON.parse(raw) };
    } catch (_) {}
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (_) {}
  }

  function setConfig(c) {
    cfg = { ...cfg, ...c };
    save();
  }

  function getConfig() { return { ...cfg }; }

  async function send(payload) {
    if (!cfg.enabled || !cfg.webhookUrl) return false;
    try {
      // Discord-style embed or generic JSON
      const body = cfg.webhookUrl.includes('discord.com')
        ? {
            embeds: [{
              title: payload.title || 'Aether Signal',
              description: payload.body || '',
              color: payload.side === 'BUY' ? 0x10b981 : 0xef4444,
              fields: payload.fields || [],
              timestamp: new Date().toISOString()
            }]
          }
        : payload;

      await fetch(cfg.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      return true;
    } catch (e) {
      console.warn('Alert failed', e);
      return false;
    }
  }

  function signalAlert(sig) {
    return send({
      title: `${sig.side} ${sig.symbol}`,
      body: `Entry ${sig.entry} | SL ${sig.stopLoss} | TP ${sig.takeProfit} | Conf ${(sig.confidence * 100).toFixed(0)}%`,
      side: sig.side,
      fields: [
        { name: 'Reasons', value: (sig.reasons || []).slice(0, 4).join('\n') || '—' }
      ]
    });
  }

  load();
  return { setConfig, getConfig, send, signalAlert };
})();
