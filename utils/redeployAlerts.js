/**
 * K45: what the Hub does around webhook redeploys that could not run.
 *
 *   onSkipped        — remember the push (pending_redeploys) and send an alert
 *   onWarnings       — DEPLOY_GITHUB_TOKEN problems: one alert per problem, project and day
 *   resumeAfterLogin — at login, redeploy what was skipped (B1)
 *   checkTokenExpiry — DEPLOY_GITHUB_TOKEN_EXPIRES reminders (30/14/7/3/1/0 days, expired)
 *   scrubSessions    — blank the GitHub token of expired sessions
 *
 * Everything is injected so tests need no DB, GitHub or Telegram. Alerts are
 * best-effort: a failure is logged and never stops a deploy or a login.
 */
const alerts = require('./webhookAlerts');

/**
 * @param {object} deps
 * @param {object} deps.state utils/hubState.js functions, already bound to the pool
 * @param {(text: string) => Promise<boolean>} deps.notify
 * @param {string} [deps.deployToken]
 * @param {string} [deps.deployTokenExpires]
 * @param {() => Date} [deps.now]
 * @param {Console} [deps.log]
 */
function createRedeployAlerts({ state, notify, deployToken = '', deployTokenExpires = '', now = () => new Date(), log = console }) {
    async function onSkipped({ deployment, cause, commit }) {
        await state.recordPendingRedeploy({
            deploymentId: deployment.id,
            githubUserId: deployment.github_user_id,
            cause,
            commit,
        });
        await notify(alerts.skipMessage(deployment, cause, commit));
    }

    async function onWarnings({ deployment, warnings, source }) {
        const day = now().toISOString().slice(0, 10);
        for (const w of warnings) {
            await state.notifyOnce(`deploy-token-warning:${w}:${deployment.id}:${day}`, alerts.tokenWarningMessage(deployment, w, source));
        }
    }

    /**
     * @param {string|number} githubUserId
     * @param {(deploymentId: number) => 'started'|'queued'} startRedeploy
     */
    async function resumeAfterLogin(githubUserId, startRedeploy) {
        const pending = await state.takePendingRedeploys(githubUserId);
        if (pending.length === 0) return [];
        for (const p of pending) {
            log.log(`[webhook] Login by ${githubUserId}: running the skipped push of #${p.deploymentId} ${p.projectName}`);
            startRedeploy(p.deploymentId);
        }
        await notify(alerts.resumeMessage(pending.map((p) => p.projectName)));
        return pending;
    }

    async function checkTokenExpiry() {
        if (!deployToken) return null;
        if (!deployTokenExpires) {
            log.warn('[deploy-token] DEPLOY_GITHUB_TOKEN is set without DEPLOY_GITHUB_TOKEN_EXPIRES — no expiry reminders.');
            return null;
        }
        const notice = alerts.expiryNotice({ expires: deployTokenExpires, now: now() });
        if (!notice) return null;
        if (notice.error) {
            log.warn(`[deploy-token] ${notice.error}`);
            return null;
        }
        return (await state.notifyOnce(notice.key, notice.text)) ? notice.key : null;
    }

    async function scrubSessions() {
        const n = await state.scrubExpiredSessionTokens();
        if (n > 0) log.log(`[sessions] Removed the GitHub token from ${n} expired session row(s)`);
        return n;
    }

    return { onSkipped, onWarnings, resumeAfterLogin, checkTokenExpiry, scrubSessions };
}

module.exports = { createRedeployAlerts };
