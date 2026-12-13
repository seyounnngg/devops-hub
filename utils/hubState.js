/**
 * K45: small DB helpers for skipped-push bookkeeping, one-off alerts and
 * session-token hygiene. Tables: migrations/0016 (also ensured at startup).
 */
const migration0016 = require('../migrations/0016_create_pending_redeploys_and_hub_notices');

/** Create the K45 tables if missing (the backend CI deploy does not run migrations). */
function ensureTables(pool) {
    return migration0016.up(pool);
}

/** Remember a skipped webhook push; a newer push for the same project replaces it. */
async function recordPendingRedeploy(pool, { deploymentId, githubUserId, cause, commit }) {
    await pool.execute(
        `INSERT INTO pending_redeploys (deployment_id, github_user_id, cause, commit_hash)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE github_user_id = VALUES(github_user_id), cause = VALUES(cause),
             commit_hash = COALESCE(VALUES(commit_hash), commit_hash), created_at = CURRENT_TIMESTAMP`,
        [deploymentId, githubUserId, cause, commit || null]
    );
}

/** A redeploy of this project is starting anyway: nothing left to resume. */
async function clearPendingRedeploy(pool, deploymentId) {
    await pool.execute('DELETE FROM pending_redeploys WHERE deployment_id = ?', [deploymentId]);
}

/**
 * Take (read and delete) this user's skipped pushes. Rows whose deployment was
 * deleted meanwhile are dropped without being returned.
 * @returns {Promise<Array<{deploymentId: number, projectName: string}>>}
 */
async function takePendingRedeploys(pool, githubUserId) {
    const [rows] = await pool.execute(
        `SELECT p.deployment_id, d.project_name
         FROM pending_redeploys p LEFT JOIN deployments d ON d.id = p.deployment_id
         WHERE p.github_user_id = ? ORDER BY p.created_at`,
        [githubUserId]
    );
    // Claim each row by deleting it: of two logins at the same moment only the
    // one whose DELETE removed the row resumes it.
    const taken = [];
    for (const r of rows) {
        const [res] = await pool.execute('DELETE FROM pending_redeploys WHERE deployment_id = ? AND github_user_id = ?', [r.deployment_id, githubUserId]);
        if (res.affectedRows === 1 && r.project_name != null) taken.push({ deploymentId: r.deployment_id, projectName: r.project_name });
    }
    return taken;
}

/**
 * Send an alert at most once per key (kept across restarts). The key is
 * claimed first (so two callers cannot both send) and released again if the
 * send fails, so a failed send is retried next time.
 * @returns {Promise<boolean>} whether it was sent now
 */
async function notifyOnce(pool, notify, key, text) {
    const [claim] = await pool.execute('INSERT IGNORE INTO hub_notices (notice_key) VALUES (?)', [key]);
    if (claim.affectedRows !== 1) return false;
    if (await notify(text)) return true;
    await pool.execute('DELETE FROM hub_notices WHERE notice_key = ?', [key]);
    return false;
}

/**
 * Expired sessions can no longer authenticate anyone, but their rows kept the
 * GitHub OAuth token (repo scope). Blank it out.
 * @returns {Promise<number>} rows scrubbed
 */
async function scrubExpiredSessionTokens(pool) {
    const [res] = await pool.execute(
        'UPDATE user_sessions SET github_access_token = NULL WHERE expires_at <= NOW() AND github_access_token IS NOT NULL'
    );
    return res.affectedRows;
}

module.exports = { ensureTables, recordPendingRedeploy, clearPendingRedeploy, takePendingRedeploys, notifyOnce, scrubExpiredSessionTokens };
