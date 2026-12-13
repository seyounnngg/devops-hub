// K45: a webhook push skipped for lack of GitHub credentials is remembered here
// and redeployed at the owner's next login; hub_notices remembers which one-off
// alerts (DEPLOY_GITHUB_TOKEN expiry reminders) were already sent.
// server.js also runs this at startup (idempotent), because the backend CI
// deploy does not run `npm run migrate`.
module.exports = {
    async up(pool) {
        await pool.execute(`
            CREATE TABLE IF NOT EXISTS pending_redeploys (
                deployment_id INT NOT NULL PRIMARY KEY,
                github_user_id BIGINT UNSIGNED NOT NULL,
                cause VARCHAR(40) NOT NULL,
                commit_hash VARCHAR(64) NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_github_user_id (github_user_id)
            )
        `);
        await pool.execute(`
            CREATE TABLE IF NOT EXISTS hub_notices (
                notice_key VARCHAR(191) NOT NULL PRIMARY KEY,
                sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
    }
};
