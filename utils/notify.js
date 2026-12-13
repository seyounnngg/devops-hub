/**
 * K45: operator alerts through inbox-bot's POST /api/notify (Telegram, stores nothing).
 *
 * Configured with NOTIFY_URL (e.g. https://inbox-bot.hgu.app/api/notify) and
 * NOTIFY_TOKEN (inbox-bot's NOTIFY_TOKEN). Without both it is a no-op, so the
 * Hub behaves as before. An alert never throws: a failed send is logged and the
 * caller carries on (a webhook response or a deployment must not depend on it).
 */
const axios = require('axios');

/**
 * @param {object} opts
 * @param {string} [opts.url]
 * @param {string} [opts.token]
 * @param {(url: string, body: object, config: object) => Promise<object>} [opts.post]
 * @param {Console} [opts.log]
 * @returns {{ enabled: boolean, notify: (text: string) => Promise<boolean> }}
 */
function createNotifier({ url, token, post = axios.post, log = console, timeoutMs = 8000 } = {}) {
    const enabled = Boolean(url && token);
    async function notify(text) {
        if (!enabled) return false;
        try {
            await post(url, { text }, {
                headers: { Authorization: `Bearer ${token}` },
                timeout: timeoutMs,
            });
            return true;
        } catch (err) {
            // Never log the request config: it carries the bearer token.
            const status = err && err.response ? `HTTP ${err.response.status}` : (err && err.code) || 'error';
            log.error(`[notify] Alert not sent (${status})`);
            return false;
        }
    }
    return { enabled, notify };
}

module.exports = { createNotifier };
