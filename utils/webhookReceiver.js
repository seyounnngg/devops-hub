/**
 * GitHub push webhook handling, with its collaborators injected so the flow
 * can be tested without a database, GitHub or Docker.
 *
 * The flow is the one server.js had inline (signature → event → branch →
 * owner session → start/queue), plus one step: a deployment whose owner is
 * not on the Hub allowlist is never redeployed — the push is only logged.
 */

/**
 * @param {object} deps
 * @param {(hookId: string) => Promise<object|null>} deps.findDeploymentByHookId
 * @param {(args: {rawBody: Buffer, signatureHeader: string, secret: string}) => boolean} deps.verifySignature
 * @param {(githubUserId: string|number) => boolean} deps.isOwnerAllowed
 * @param {(githubUserId: string|number) => Promise<object|null>} deps.getIdentity
 * @param {(deploymentId: number) => 'started'|'queued'} deps.startRedeploy
 * @param {Console} [deps.log]
 */
function createWebhookReceiver({ findDeploymentByHookId, verifySignature, isOwnerAllowed, getIdentity, startRedeploy, log = console }) {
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

        const identity = await getIdentity(deployment.github_user_id);
        if (!identity) {
            log.error(`[webhook] No active session for user ${deployment.github_user_id} — cannot auto-redeploy ${deployment.project_name}. They need to log in again.`);
            return res.json({ success: true, message: 'No active session for this project\'s owner — auto-redeploy skipped. Ask them to log in again.' });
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
 * @returns {Promise<'deployed'|'gone'|'not_allowed'|'no_session'>}
 */
async function runWebhookRedeploy({ deploymentId, loadDeployment, isOwnerAllowed, getIdentity, runRedeploy, log = console }) {
    const deployment = await loadDeployment(deploymentId);
    if (!deployment) return 'gone'; // deleted meanwhile
    if (!isOwnerAllowed(deployment.github_user_id)) {
        logOwnerNotAllowed(log, deployment);
        return 'not_allowed';
    }
    const identity = await getIdentity(deployment.github_user_id);
    if (!identity) {
        log.error(`[webhook] No active session for user ${deployment.github_user_id} — cannot auto-redeploy ${deployment.project_name}.`);
        return 'no_session';
    }
    await runRedeploy(identity, deployment, { triggeredBy: 'webhook' });
    return 'deployed';
}

function logOwnerNotAllowed(log, deployment) {
    log.warn(`[webhook] Not redeploying #${deployment.id} ${deployment.project_name}: owner ${deployment.github_user_id} is not in ALLOWED_GITHUB_IDS`);
}

module.exports = { createWebhookReceiver, runWebhookRedeploy };
