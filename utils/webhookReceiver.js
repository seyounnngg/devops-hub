/**
 * GitHub push webhook handling, with its collaborators injected so the flow
 * can be tested without a database, GitHub or Docker.
 *
 * The flow is the one server.js had inline (signature → event → branch →
 * owner credentials → start/queue), plus one step: a deployment whose owner is
 * not on the Hub allowlist is never redeployed — the push is only logged.
 *
 * K45: a push that cannot be redeployed for lack of GitHub credentials is
 * handed to onSkipped (recorded for the owner's next login + Telegram alert).
 */

/**
 * @param {object} deps
 * @param {(hookId: string) => Promise<object|null>} deps.findDeploymentByHookId
 * @param {(args: {rawBody: Buffer, signatureHeader: string, secret: string}) => boolean} deps.verifySignature
 * @param {(githubUserId: string|number) => boolean} deps.isOwnerAllowed
 * @param {(deployment: object) => Promise<{ok: boolean, identity?: object, cause?: string, warnings: string[]}>} deps.resolveIdentity
 *        K45: which GitHub credential the redeploy would clone with (utils/webhookIdentity.js)
 * @param {(deploymentId: number) => 'started'|'queued'} deps.startRedeploy
 * @param {(args: {deployment: object, cause: string, commit: string|null}) => Promise<void>} [deps.onSkipped]
 *        K45: remember the push for the next login and send an alert
 * @param {Console} [deps.log]
 */
function createWebhookReceiver({ findDeploymentByHookId, verifySignature, isOwnerAllowed, resolveIdentity, startRedeploy, onSkipped = async () => {}, log = console }) {
    return async function githubWebhook(req, res) {
        const hookId = req.headers['x-github-hook-id'];
        const signature = req.headers['x-hub-signature-256'];
        const event = req.headers['x-github-event'];

        if (!hookId || !signature || !req.rawBody) {
            return res.status(400).json({ error: 'Missing webhook headers' });
        }

        let deployment;
        try {
            deployment = await findDeploymentByHookId(hookId);
            if (!deployment) {
                return res.status(404).json({ error: 'Unknown webhook' });
            }
        } catch (e) {
            log.error('[webhook] DB lookup failed:', e.message);
            return res.status(500).json({ error: 'Internal error' });
        }

        if (!verifySignature({ rawBody: req.rawBody, signatureHeader: signature, secret: deployment.webhook_secret })) {
            return res.status(401).json({ error: 'Invalid signature' });
        }

        if (event === 'ping') {
            return res.json({ success: true, message: 'pong' });
        }
        if (event !== 'push') {
            return res.json({ success: true, message: `ignored (${event} event)` });
        }

        const pushedBranch = (req.body?.ref || '').replace('refs/heads/', '');
        if (pushedBranch !== deployment.branch) {
            return res.json({ success: true, message: `ignored (push to ${pushedBranch}, this deployment tracks ${deployment.branch})` });
        }

        if (!isOwnerAllowed(deployment.github_user_id)) {
            logOwnerNotAllowed(log, deployment);
            return res.json({ success: true, message: 'ignored (this project\'s owner is not allowed on this Hub)' });
        }

        // Only checks that some credential works; the background run resolves it
        // again (and reports deploy-token warnings), since it may run later.
        const resolved = await resolveIdentity(deployment);
        if (!resolved.ok) {
            logSkipped(log, deployment, resolved.cause);
            res.json({ success: true, message: SKIP_RESPONSES[resolved.cause] || SKIP_RESPONSES.no_session });
            // After the response: GitHub gives a delivery ~10 s, and the alert may be slow.
            await reportSkipped(onSkipped, log, { deployment, cause: resolved.cause, commit: req.body?.after || null });
            return res;
        }

        // Respond right away — GitHub's webhook delivery has its own short timeout,
        // and a build can take minutes. The redeploy keeps running in the background;
        // progress shows up in the normal Live Logs / Deployment History UI.
        // K16: if this project is already deploying, the push is queued and run after it.
        const state = startRedeploy(deployment.id);
        return res.json({
            success: true,
            message: state === 'queued'
                ? 'A deployment of this project is running — this push will be deployed right after it'
                : 'Redeploy triggered'
        });
    };
}

/**
 * Background part of a webhook redeploy (also runs for a push queued behind
 * another deployment). Re-reads the row and re-checks the owner, since the
 * allowlist check in the receiver may have happened a deployment ago.
 * @returns {Promise<'deployed'|'gone'|'not_allowed'|'skipped'>}
 */
async function runWebhookRedeploy({ deploymentId, loadDeployment, isOwnerAllowed, resolveIdentity, runRedeploy, onSkipped = async () => {}, onWarnings = async () => {}, log = console }) {
    const deployment = await loadDeployment(deploymentId);
    if (!deployment) return 'gone'; // deleted meanwhile
    if (!isOwnerAllowed(deployment.github_user_id)) {
        logOwnerNotAllowed(log, deployment);
        return 'not_allowed';
    }
    const resolved = await resolveIdentity(deployment);
    if (resolved.warnings && resolved.warnings.length) {
        try {
            await onWarnings({ deployment, warnings: resolved.warnings, source: resolved.ok ? resolved.identity.source : null });
        } catch (err) {
            log.error('[webhook] Reporting deploy-token warnings failed:', err.message);
        }
    }
    if (!resolved.ok) {
        logSkipped(log, deployment, resolved.cause);
        await reportSkipped(onSkipped, log, { deployment, cause: resolved.cause, commit: null });
        return 'skipped';
    }
    log.log(`[webhook] Redeploying #${deployment.id} ${deployment.project_name} with ${resolved.identity.source} credentials`);
    await runRedeploy(resolved.identity, deployment, { triggeredBy: 'webhook' });
    return 'deployed';
}

const SKIP_RESPONSES = {
    no_session: 'No active session for this project\'s owner — auto-redeploy skipped. It runs at their next login.',
    session_token_rejected: 'GitHub rejected the owner\'s stored token — auto-redeploy skipped. It runs at their next login.',
    github_unreachable: 'GitHub API unreachable or erroring — auto-redeploy skipped. It runs at the owner\'s next login.',
};

const SKIP_LOGS = {
    no_session: 'No active session',
    session_token_rejected: 'GitHub rejected the stored session token',
    github_unreachable: 'GitHub API unreachable or erroring',
};

function logSkipped(log, deployment, cause) {
    log.error(`[webhook] ${SKIP_LOGS[cause] || cause} for user ${deployment.github_user_id} — cannot auto-redeploy ${deployment.project_name}. Recorded for their next login.`);
}

async function reportSkipped(onSkipped, log, args) {
    try {
        await onSkipped(args);
    } catch (err) {
        log.error('[webhook] Recording / reporting a skipped push failed:', err.message);
    }
}

function logOwnerNotAllowed(log, deployment) {
    log.warn(`[webhook] Not redeploying #${deployment.id} ${deployment.project_name}: owner ${deployment.github_user_id} is not in ALLOWED_GITHUB_IDS`);
}

module.exports = { createWebhookReceiver, runWebhookRedeploy };
