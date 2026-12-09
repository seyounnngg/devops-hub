const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
    parseAllowedGithubIds,
    isAllowedGithubId,
    extractSessionToken,
    createAllowlistMiddleware,
    notAllowedPage,
    PUBLIC_PATHS,
} = require('../utils/accessControl');

const OWNER = '271898647';
const quiet = { warn() {}, error() {}, log() {} };

function recordingLog() {
    const lines = [];
    return { lines, warn: (...a) => lines.push(['warn', a.join(' ')]), error: (...a) => lines.push(['error', a.join(' ')]), log() {} };
}

// --- parsing -----------------------------------------------------------------

test('single id', () => {
    assert.deepEqual([...parseAllowedGithubIds('271898647', quiet)], [OWNER]);
});

test('several ids, spaces and empty entries', () => {
    const ids = parseAllowedGithubIds(' 271898647 , 42,,7 ,', quiet);
    assert.deepEqual([...ids].sort(), ['271898647', '42', '7']);
});

test('missing, empty or blank list allows nobody', () => {
    for (const raw of [undefined, null, '', '   ', ',,']) {
        const ids = parseAllowedGithubIds(raw, quiet);
        assert.equal(ids.size, 0, `raw=${JSON.stringify(raw)}`);
        assert.equal(isAllowedGithubId(ids, OWNER), false);
        assert.equal(isAllowedGithubId(ids, Number(OWNER)), false);
    }
});

test('invalid entries are dropped with a warning, valid ones kept', () => {
    const log = recordingLog();
    const ids = parseAllowedGithubIds('abc, 0, -5, 12.5, 0123, seyounnngg, 271898647', log);
    assert.deepEqual([...ids], [OWNER]);
    assert.equal(log.lines.filter(([lvl]) => lvl === 'warn').length, 6);
});

test('only invalid entries means nobody', () => {
    const ids = parseAllowedGithubIds('seyounnngg', quiet);
    assert.equal(ids.size, 0);
});

test('ids match whether given as number or string', () => {
    const ids = parseAllowedGithubIds(OWNER, quiet);
    assert.equal(isAllowedGithubId(ids, 271898647), true);
    assert.equal(isAllowedGithubId(ids, '271898647'), true);
    assert.equal(isAllowedGithubId(ids, ' 271898647 '), true);
    assert.equal(isAllowedGithubId(ids, 271898648), false);
    assert.equal(isAllowedGithubId(ids, undefined), false);
    assert.equal(isAllowedGithubId(ids, null), false);
});

test('token comes from the cookie first, then the Bearer header', () => {
    assert.equal(extractSessionToken({ cookies: { session: 'c' }, headers: { authorization: 'Bearer h' } }), 'c');
    assert.equal(extractSessionToken({ cookies: {}, headers: { authorization: 'Bearer h' } }), 'h');
    assert.equal(extractSessionToken({ headers: {} }), null);
    assert.equal(extractSessionToken({ cookies: {}, headers: { authorization: 'Bearer' } }), null);
});

// --- middleware --------------------------------------------------------------

function fakeRes() {
    return {
        statusCode: 200, body: undefined, cleared: [],
        status(c) { this.statusCode = c; return this; },
        json(b) { this.body = b; return this; },
        clearCookie(name, opts) { this.cleared.push([name, opts]); return this; },
    };
}

function makeMiddleware({ allowed = OWNER, revoke } = {}) {
    const revoked = [];
    const verifyCalls = [];
    const mw = createAllowlistMiddleware({
        allowedIds: parseAllowedGithubIds(allowed, quiet),
        verifyToken: (t) => {
            verifyCalls.push(t);
            if (t.startsWith('bad')) throw new Error('jwt malformed');
            return JSON.parse(t); // test tokens are the decoded payload as JSON
        },
        revokeSessions: revoke || (async (id) => { revoked.push(id); }),
        cookieOptions: () => ({ domain: '.hgu.app', path: '/' }),
        log: quiet,
    });
    return { mw, revoked, verifyCalls };
}

async function run(mw, req) {
    const res = fakeRes();
    let nextCalled = false;
    await mw({ method: 'GET', path: '/deployments', cookies: {}, headers: {}, ...req }, res, () => { nextCalled = true; });
    return { res, nextCalled };
}

const tok = (payload) => JSON.stringify(payload);

test('no token passes through (route still answers 401)', async () => {
    const { mw, revoked } = makeMiddleware();
    const { nextCalled, res } = await run(mw, {});
    assert.equal(nextCalled, true);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(revoked, []);
});

test('invalid JWT passes through (route still answers 401)', async () => {
    const { mw, revoked } = makeMiddleware();
    const { nextCalled } = await run(mw, { cookies: { session: 'bad-token' } });
    assert.equal(nextCalled, true);
    assert.deepEqual(revoked, []);
});

test('allowed account passes through, cookie or Bearer', async () => {
    const { mw, revoked } = makeMiddleware();
    assert.equal((await run(mw, { cookies: { session: tok({ id: 271898647, token_id: 't' }) } })).nextCalled, true);
    assert.equal((await run(mw, { headers: { authorization: `Bearer ${tok({ id: 271898647, token_id: 't' })}` } })).nextCalled, true);
    assert.deepEqual(revoked, []);
});

test('other account: sessions revoked, cookie cleared, 403', async () => {
    const { mw, revoked } = makeMiddleware();
    const { nextCalled, res } = await run(mw, { cookies: { session: tok({ id: 999, token_id: 't' }) } });
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, 'NOT_ALLOWED');
    assert.deepEqual(revoked, ['999']);
    assert.deepEqual(res.cleared, [['session', { domain: '.hgu.app', path: '/' }]]);
});

test('other account via Bearer header is refused too', async () => {
    const { mw, revoked } = makeMiddleware();
    const { nextCalled, res } = await run(mw, { headers: { authorization: `Bearer ${tok({ id: 999, token_id: 't' })}` } });
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 403);
    assert.deepEqual(revoked, ['999']);
});

test('still 403 when revoking the sessions fails (fail closed)', async () => {
    const { mw } = makeMiddleware({ revoke: async () => { throw new Error('db down'); } });
    const { nextCalled, res } = await run(mw, { cookies: { session: tok({ id: 999, token_id: 't' }) } });
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 403);
});

test('empty allowlist refuses every session, owner included', async () => {
    const { mw, revoked } = makeMiddleware({ allowed: '' });
    const { nextCalled, res } = await run(mw, { cookies: { session: tok({ id: 271898647, token_id: 't' }) } });
    assert.equal(nextCalled, false);
    assert.equal(res.statusCode, 403);
    assert.deepEqual(revoked, [OWNER]);
});

test('public paths are not checked (webhook, OAuth, logout, health)', async () => {
    const { mw, revoked, verifyCalls } = makeMiddleware({ allowed: '' });
    for (const path of ['/', '/auth/github', '/auth/github/callback', '/auth/logout', '/webhooks/github']) {
        const { nextCalled } = await run(mw, { method: 'POST', path, cookies: { session: tok({ id: 999, token_id: 't' }) } });
        assert.equal(nextCalled, true, path);
    }
    assert.deepEqual(revoked, []);
    assert.deepEqual(verifyCalls, [], 'tokens on public paths are not even decoded');
    assert.equal(PUBLIC_PATHS.size, 5);
});

test('variants of public paths are checked, not skipped (safe side)', async () => {
    const { mw } = makeMiddleware();
    for (const path of ['/webhooks/github/', '/Webhooks/github', '/me', '/auth/github/callback/x']) {
        const { nextCalled, res } = await run(mw, { path, cookies: { session: tok({ id: 999, token_id: 't' }) } });
        assert.equal(nextCalled, false, path);
        assert.equal(res.statusCode, 403, path);
    }
});

test('payload without an id passes through to the normal 401 path', async () => {
    const { mw, revoked } = makeMiddleware();
    const { nextCalled } = await run(mw, { cookies: { session: tok({ token_id: 't' }) } });
    assert.equal(nextCalled, true);
    assert.deepEqual(revoked, []);
});

// --- refusal page ------------------------------------------------------------

test('refusal page links home and escapes the URL', () => {
    const html = notAllowedPage('https://hgu.app');
    assert.match(html, /허용된 GitHub 계정만/);
    assert.match(html, /href="https:\/\/hgu\.app"/);
    assert.doesNotMatch(notAllowedPage('"><script>x</script>'), /<script>/);
});
