const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createWebhookIdentityResolver } = require('../utils/webhookIdentity');

const OWNER = '271898647';
const DEPLOYMENT = { id: 214, project_name: 'study', repository_name: 'study-app', github_user_id: 271898647 };
const quiet = { warn() {}, error() {}, log() {} };

/**
 * Fake GitHub API. `routes` maps "TOKEN GET path" (token or "-" for none) to
 * {status, data} or 'down' (network error). Unlisted → 404.
 */
function github(routes) {
    const calls = [];
    const githubGet = async (path, token) => {
        const key = `${token || '-'} ${path}`;
        calls.push(key);
        const r = routes[key];
        if (r === 'down') throw Object.assign(new Error('getaddrinfo EAI_AGAIN api.github.com'), { code: 'EAI_AGAIN' });
        return r || { status: 404, data: { message: 'Not Found' } };
    };
    return { githubGet, calls };
}

const me = (id = 271898647, login = 'seyounnngg') => ({ status: 200, data: { id, login } });
const repo = (isPrivate) => ({ status: 200, data: { private: isPrivate } });

function resolver({ deployToken = '', session = null, routes = {} } = {}) {
    const gh = github(routes);
    const r = createWebhookIdentityResolver({ deployToken, getSessionToken: async () => session, githubGet: gh.githubGet, log: quiet });
    return { resolve: () => r.resolve(DEPLOYMENT), calls: gh.calls };
}

test('deploy token of the owner with access to the repo is used first', async () => {
    const { resolve, calls } = resolver({
        deployToken: 'pat', session: 'sess',
        routes: { 'pat /user': me(), 'pat /repos/seyounnngg/study-app': repo(true) },
    });
    const r = await resolve();
    assert.deepEqual(r, { ok: true, warnings: [], identity: { id: OWNER, username: 'seyounnngg', github_access_token: 'pat', source: 'deploy_token' } });
    assert.ok(!calls.some((c) => c.startsWith('sess')), 'the session token is not even tried');
});

test('without a deploy token: the session token, as before K45', async () => {
    const { resolve } = resolver({ session: 'sess', routes: { 'sess /user': me() } });
    const r = await resolve();
    assert.equal(r.ok, true);
    assert.deepEqual(r.identity, { id: OWNER, username: 'seyounnngg', github_access_token: 'sess', source: 'session' });
    assert.deepEqual(r.warnings, []);
});

test('rejected deploy token: warning, falls back to the session', async () => {
    const { resolve } = resolver({
        deployToken: 'pat', session: 'sess',
        routes: { 'pat /user': { status: 401, data: {} }, 'sess /user': me() },
    });
    const r = await resolve();
    assert.equal(r.identity.source, 'session');
    assert.deepEqual(r.warnings, ['deploy_token_rejected']);
});

test('deploy token without access to this repo: warning, falls back', async () => {
    const { resolve } = resolver({
        deployToken: 'pat', session: 'sess',
        routes: { 'pat /user': me(), 'sess /user': me() },
    });
    const r = await resolve();
    assert.equal(r.identity.source, 'session');
    assert.deepEqual(r.warnings, ['deploy_token_no_access']);
});

test('GitHub errors on the repo check are not reported as missing access', async () => {
    for (const status of [403, 429, 502]) {
        const { resolve } = resolver({
            deployToken: 'pat', session: 'sess',
            routes: { 'pat /user': me(), 'pat /repos/seyounnngg/study-app': { status, data: {} }, 'sess /user': me() },
        });
        assert.deepEqual((await resolve()).warnings, ['deploy_token_unreachable'], String(status));
    }
});

test('session token check hitting a rate limit is github_unreachable, not rejected', async () => {
    const { resolve } = resolver({ session: 'sess', routes: { 'sess /user': { status: 403, data: {} } } });
    assert.equal((await resolve()).cause, 'github_unreachable');
});

test('deploy token of another GitHub account is never used for this owner', async () => {
    const { resolve, calls } = resolver({
        deployToken: 'pat',
        routes: { 'pat /user': me(1, 'someone'), '- /user/271898647': me(), '- /repos/seyounnngg/study-app': repo(false) },
    });
    const r = await resolve();
    assert.equal(r.identity.source, 'public');
    assert.equal(r.identity.github_access_token, '');
    assert.deepEqual(r.warnings, ['deploy_token_other_user']);
    assert.ok(!calls.includes('pat /repos/someone/study-app'));
});

test('no session, public repo: clone without a token', async () => {
    const { resolve } = resolver({ routes: { '- /user/271898647': me(), '- /repos/seyounnngg/study-app': repo(false) } });
    const r = await resolve();
    assert.deepEqual(r.identity, { id: OWNER, username: 'seyounnngg', github_access_token: '', source: 'public' });
});

test('no session, private repo: skipped with cause no_session', async () => {
    const { resolve } = resolver({ routes: { '- /user/271898647': me(), '- /repos/seyounnngg/study-app': { status: 404, data: {} } } });
    assert.deepEqual(await resolve(), { ok: false, cause: 'no_session', warnings: [] });
});

test('a repo the API reports without private:false is not treated as public', async () => {
    const { resolve } = resolver({ routes: { '- /user/271898647': me(), '- /repos/seyounnngg/study-app': { status: 200, data: {} } } });
    assert.equal((await resolve()).ok, false);
});

test('session token rejected by GitHub → session_token_rejected', async () => {
    const { resolve } = resolver({ session: 'sess', routes: { 'sess /user': { status: 401, data: {} } } });
    assert.deepEqual(await resolve(), { ok: false, cause: 'session_token_rejected', warnings: [] });
});

test('GitHub down → github_unreachable (deploy token warning too)', async () => {
    const { resolve } = resolver({ deployToken: 'pat', session: 'sess', routes: { 'pat /user': 'down', 'sess /user': 'down', '- /user/271898647': 'down' } });
    assert.deepEqual(await resolve(), { ok: false, cause: 'github_unreachable', warnings: ['deploy_token_unreachable'] });
});

test('owner login learnt from the deploy token is reused for the public check', async () => {
    const { resolve, calls } = resolver({
        deployToken: 'pat',
        routes: { 'pat /user': me(), '- /repos/seyounnngg/study-app': repo(false) },
    });
    const r = await resolve();
    assert.equal(r.identity.source, 'public');
    assert.deepEqual(r.warnings, ['deploy_token_no_access']);
    assert.ok(!calls.includes('- /user/271898647'));
});

test('repository and login are URL-encoded into the API path', async () => {
    const gh = github({});
    const r = createWebhookIdentityResolver({ getSessionToken: async () => null, githubGet: gh.githubGet, log: quiet });
    await r.resolve({ ...DEPLOYMENT, repository_name: 'a/../b' });
    assert.deepEqual(gh.calls, ['- /user/271898647']);
    const gh2 = github({ '- /user/271898647': me(271898647, 'x y') });
    const r2 = createWebhookIdentityResolver({ getSessionToken: async () => null, githubGet: gh2.githubGet, log: quiet });
    await r2.resolve({ ...DEPLOYMENT, repository_name: 'a/../b' });
    assert.equal(gh2.calls[1], '- /repos/x%20y/a%2F..%2Fb');
});
