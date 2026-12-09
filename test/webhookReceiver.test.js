const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createWebhookReceiver, runWebhookRedeploy } = require('../utils/webhookReceiver');

const OWNER = '271898647';
const OTHER = '999';

function recordingLog() {
    const lines = [];
    return { lines, warn: (...a) => lines.push(['warn', a.join(' ')]), error: (...a) => lines.push(['error', a.join(' ')]), log() {} };
}

function deploymentOf(owner, extra = {}) {
    return { id: 214, project_name: 'gotgot', github_user_id: owner, branch: 'main', webhook_secret: 's', ...extra };
}

function setup({ deployment = deploymentOf(OWNER), signatureOk = true, identity = { id: OWNER, username: 'u', github_access_token: 'x' }, state = 'started', lookupThrows = false } = {}) {
    const calls = { getIdentity: [], startRedeploy: [], verify: 0 };
    const log = recordingLog();
    const handler = createWebhookReceiver({
        findDeploymentByHookId: async () => { if (lookupThrows) throw new Error('db down'); return deployment; },
        verifySignature: () => { calls.verify++; return signatureOk; },
        isOwnerAllowed: (id) => String(id) === OWNER,
        getIdentity: async (id) => { calls.getIdentity.push(id); return identity; },
        startRedeploy: (id) => { calls.startRedeploy.push(id); return state; },
        log,
    });
    return { handler, calls, log };
}

function fakeRes() {
    return {
        statusCode: 200, body: undefined,
        status(c) { this.statusCode = c; return this; },
        json(b) { this.body = b; return this; },
    };
}

function pushReq({ event = 'push', ref = 'refs/heads/main', headers = {} } = {}) {
    return {
        headers: { 'x-github-hook-id': '123', 'x-hub-signature-256': 'sha256=abc', 'x-github-event': event, ...headers },
        rawBody: Buffer.from('{}'),
        body: { ref },
    };
}

async function call(handler, req) {
    const res = fakeRes();
    await handler(req, res);
    return res;
}

// --- the new rule ------------------------------------------------------------

test('push to a project whose owner is not allowed: no redeploy, only a log line', async () => {
    const { handler, calls, log } = setup({ deployment: deploymentOf(OTHER) });
    const res = await call(handler, pushReq());
    assert.equal(res.statusCode, 200);
    assert.match(res.body.message, /owner is not allowed/);
    assert.deepEqual(calls.startRedeploy, []);
    assert.deepEqual(calls.getIdentity, [], 'the other user\'s GitHub token is not even looked up');
    const warn = log.lines.find(([lvl]) => lvl === 'warn');
    assert.ok(warn, 'a warning is logged');
    assert.match(warn[1], /#214 gotgot/);
    assert.match(warn[1], /owner 999/);
});

test('owner check happens only after the signature is verified', async () => {
    const { handler, calls, log } = setup({ deployment: deploymentOf(OTHER), signatureOk: false });
    const res = await call(handler, pushReq());
    assert.equal(res.statusCode, 401);
    assert.equal(log.lines.length, 0, 'forged requests do not produce allowlist log lines');
    assert.deepEqual(calls.startRedeploy, []);
});

test('allowed owner: redeploy starts as before', async () => {
    const { handler, calls } = setup();
    const res = await call(handler, pushReq());
    assert.equal(res.body.message, 'Redeploy triggered');
    assert.deepEqual(calls.getIdentity, [OWNER]);
    assert.deepEqual(calls.startRedeploy, [214]);
});

test('allowed owner, numeric id from DB bigint still matches', async () => {
    const { handler, calls } = setup({ deployment: deploymentOf(271898647) });
    await call(handler, pushReq());
    assert.deepEqual(calls.startRedeploy, [214]);
});

// --- existing behaviour, unchanged -------------------------------------------

test('missing headers → 400', async () => {
    const { handler } = setup();
    const res = await call(handler, { headers: {}, rawBody: Buffer.from('{}'), body: {} });
    assert.equal(res.statusCode, 400);
});

test('unknown hook → 404', async () => {
    const { handler } = setup({ deployment: null });
    assert.equal((await call(handler, pushReq())).statusCode, 404);
});

test('lookup failure → 500', async () => {
    const { handler } = setup({ lookupThrows: true });
    assert.equal((await call(handler, pushReq())).statusCode, 500);
});

test('bad signature → 401', async () => {
    const { handler, calls } = setup({ signatureOk: false });
    assert.equal((await call(handler, pushReq())).statusCode, 401);
    assert.deepEqual(calls.startRedeploy, []);
});

test('ping → pong, other events ignored', async () => {
    const { handler, calls } = setup();
    assert.equal((await call(handler, pushReq({ event: 'ping' }))).body.message, 'pong');
    assert.match((await call(handler, pushReq({ event: 'issues' }))).body.message, /ignored \(issues event\)/);
    assert.deepEqual(calls.startRedeploy, []);
});

test('push to another branch is ignored', async () => {
    const { handler, calls } = setup();
    const res = await call(handler, pushReq({ ref: 'refs/heads/dev' }));
    assert.match(res.body.message, /ignored \(push to dev/);
    assert.deepEqual(calls.startRedeploy, []);
});

test('allowed owner without an active session: skipped with a message', async () => {
    const { handler, calls } = setup({ identity: null });
    const res = await call(handler, pushReq());
    assert.match(res.body.message, /No active session/);
    assert.deepEqual(calls.startRedeploy, []);
});

test('project busy → queued message', async () => {
    const { handler } = setup({ state: 'queued' });
    assert.match((await call(handler, pushReq())).body.message, /deployed right after it/);
});

// --- background / queued run -------------------------------------------------

function bgDeps(deployment, { identity = { id: OWNER } } = {}) {
    const calls = { runRedeploy: [], getIdentity: [] };
    const log = recordingLog();
    return {
        calls, log,
        deps: {
            deploymentId: 214,
            loadDeployment: async () => deployment,
            isOwnerAllowed: (id) => String(id) === OWNER,
            getIdentity: async (id) => { calls.getIdentity.push(id); return identity; },
            runRedeploy: async (ident, d, opts) => { calls.runRedeploy.push([ident, d.id, opts]); },
            log,
        },
    };
}

test('queued push for a project whose owner is not allowed: no redeploy, logged', async () => {
    const { deps, calls, log } = bgDeps(deploymentOf(OTHER));
    assert.equal(await runWebhookRedeploy(deps), 'not_allowed');
    assert.deepEqual(calls.runRedeploy, []);
    assert.deepEqual(calls.getIdentity, []);
    assert.match(log.lines[0][1], /Not redeploying #214 gotgot: owner 999/);
});

test('queued push for the allowed owner redeploys with triggeredBy webhook', async () => {
    const { deps, calls } = bgDeps(deploymentOf(OWNER));
    assert.equal(await runWebhookRedeploy(deps), 'deployed');
    assert.deepEqual(calls.runRedeploy, [[{ id: OWNER }, 214, { triggeredBy: 'webhook' }]]);
});

test('queued push: deleted project or no session does nothing', async () => {
    assert.equal(await runWebhookRedeploy(bgDeps(null).deps), 'gone');
    const { deps, calls } = bgDeps(deploymentOf(OWNER), { identity: null });
    assert.equal(await runWebhookRedeploy(deps), 'no_session');
    assert.deepEqual(calls.runRedeploy, []);
});
