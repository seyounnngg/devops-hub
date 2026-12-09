/**
 * Hub access allowlist (ALLOWED_GITHUB_IDS).
 *
 * Only the GitHub accounts listed here may log in or use a session. The list
 * is fail-closed: missing, empty or all-invalid means nobody gets in.
 */

const SESSION_COOKIE = 'session';

// Paths that never need a session. Everything else is checked when a session
// token is present. Only exact matches are skipped: Express also routes
// case/trailing-slash variants, and those simply get checked (safe side).
const PUBLIC_PATHS = new Set([
    '/',
    '/auth/github',
    '/auth/github/callback',
    '/auth/logout',
    '/webhooks/github',
]);

/** Parse "1,2, 3" into a Set of canonical id strings. Bad entries are dropped. */
function parseAllowedGithubIds(raw, log = console) {
    const ids = new Set();
    if (raw === undefined || raw === null) return ids;
    for (const part of String(raw).split(',')) {
        const v = part.trim();
        if (v === '') continue;
        if (/^[1-9][0-9]{0,19}$/.test(v)) {
            ids.add(v);
        } else {
            log.warn(`[access] Ignoring invalid ALLOWED_GITHUB_IDS entry: "${v}" (must be a numeric GitHub user id)`);
        }
    }
    return ids;
}

/** GitHub ids arrive as numbers (API/JWT) or strings (DB varchar/bigint). */
function isAllowedGithubId(allowedIds, id) {
    if (id === undefined || id === null) return false;
    return allowedIds.has(String(id).trim());
}

/** Same lookup order as getAuthenticatedUser: httpOnly cookie, then Bearer header. */
function extractSessionToken(req) {
    if (req.cookies && req.cookies[SESSION_COOKIE]) return req.cookies[SESSION_COOKIE];
    const header = req.headers && req.headers.authorization;
    return header ? header.split(' ')[1] || null : null;
}

const NOT_ALLOWED_MESSAGE = 'This Hub is private. Your GitHub account is not allowed to use it.';

/**
 * Express middleware: a request carrying a valid session for an account that
 * is not on the allowlist gets that account's sessions revoked, its cookie
 * cleared and a 403. Requests without a (valid) token pass through so the
 * route keeps answering 401 as before.
 */
function createAllowlistMiddleware({ allowedIds, verifyToken, revokeSessions, cookieOptions, log = console }) {
    return async function allowlistMiddleware(req, res, next) {
        if (PUBLIC_PATHS.has(req.path)) return next();

        const token = extractSessionToken(req);
        if (!token) return next();

        let decoded;
        try {
            decoded = verifyToken(token);
        } catch (_) {
            return next(); // invalid/expired — the route answers 401
        }
        if (!decoded || decoded.id === undefined || decoded.id === null) return next();
        if (isAllowedGithubId(allowedIds, decoded.id)) return next();

        log.warn(`[access] Refused ${req.method} ${req.path} for GitHub user ${decoded.id} (not in ALLOWED_GITHUB_IDS); revoking their sessions`);
        try {
            await revokeSessions(String(decoded.id));
        } catch (e) {
            log.error(`[access] Could not revoke sessions for GitHub user ${decoded.id}:`, e.message);
        }
        res.clearCookie(SESSION_COOKIE, cookieOptions ? cookieOptions() : undefined);
        return res.status(403).json({ error: NOT_ALLOWED_MESSAGE, code: 'NOT_ALLOWED' });
    };
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Page shown by the OAuth callback when the account is not on the allowlist. */
function notAllowedPage(frontendUrl) {
    const home = escapeHtml(frontendUrl || '/');
    return `<!DOCTYPE html>
<html lang="ko">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>접근 불가</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 32rem; margin: 4rem auto; padding: 0 1rem; line-height: 1.6">
<h1>접근할 수 없습니다</h1>
<p>이 Hub는 허용된 GitHub 계정만 사용할 수 있습니다. 로그인한 계정은 허용 목록에 없습니다.</p>
<p lang="en">This Hub is private. Your GitHub account is not allowed to use it.</p>
<p><a href="${home}">돌아가기</a></p>
</body>
</html>`;
}

module.exports = {
    PUBLIC_PATHS,
    NOT_ALLOWED_MESSAGE,
    parseAllowedGithubIds,
    isAllowedGithubId,
    extractSessionToken,
    createAllowlistMiddleware,
    notAllowedPage,
};
