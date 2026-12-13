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

const OK = { ok: true, warnings: [], identity: { id: OWNER, username: 'u', github_access_token: 'x', source: 'session' } };

function setup({ deployment = deploymentOf(OWNER), signatureOk = true, resolved = OK, state = 'started', lookupThrows = false, skippedThrows = false } = {}) {
    const calls = { getIdentity: [], startRedeploy: [], verify: 0, skipped: [] };
    const log = recordingLog();
    const handler = createWebhookReceiver({
        findDeploymentByHookId: async () => { if (lookupThrows) throw new Error('db down'); return deployment; },
        verifySignature: () => { calls.verify++; return signatureOk; },
        isOwnerAllowed: (id) => String(id) === OWNER,
        resolveIdentity: async (d) => { calls.getIdentity.push(d.github_user_id); return resolved; },
        startRedeploy: (id) => { calls.startRedeploy.push(id); return state; },
        onSkipped: async (args) => { calls.skipped.push(args); if (skippedThrows) throw new Error('db down'); },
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

function pushReq({ event = 'push', ref = 'refs/heads/main', headers = {}, after = 'fca3af4041226485a87747d9f16daf9256558c7e' } = {}) {
    return {
        headers: { 'x-github-hook-id': '123', 'x-hub-signature-256': 'sha256=abc', 'x-github-event': event, ...headers },
        rawBody: Buffer.from('{}'),
        body: { ref, after },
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
    assert.deepEqual(calls.getIdentity, [271898647]);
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

test('allowed owner without an active session: skipped with a message, recorded for the next login', async () => {
    const { handler, calls, log } = setup({ resolved: { ok: false, cause: 'no_session', warnings: [] } });
    const res = await call(handler, pushReq());
    assert.equal(res.statusCode, 200);
    assert.match(res.body.message, /No active session.*next login/);
    assert.deepEqual(calls.startRedeploy, []);
    assert.equal(calls.skipped.length, 1);
    assert.equal(calls.skipped[0].cause, 'no_session');
    assert.equal(calls.skipped[0].commit, 'fca3af4041226485a87747d9f16daf9256558c7e');
    assert.equal(calls.skipped[0].deployment.id, 214);
    assert.match(log.lines.find(([l]) => l === 'error')[1], /No active session for user 271898647 — cannot auto-redeploy gotgot/);
});

test('skip causes are told apart in the response', async () => {
    for (const [cause, re] of [['session_token_rejected', /GitHub rejected/], ['github_unreachable', /unreachable/]]) {
        const { handler, calls } = setup({ resolved: { ok: false, cause, warnings: [] } });
        assert.match((await call(handler, pushReq())).body.message, re);
        assert.equal(calls.skipped[0].cause, cause);
    }
});

test('the webhook is answered before the skipped push is recorded and alerted', async () => {
    let release;
    const gate = new Promise((r) => { release = r; });
    const order = [];
    const handler = createWebhookReceiver({
        findDeploymentByHookId: async () => deploymentOf(OWNER),
        verifySignature: () => true,
        isOwnerAllowed: () => true,
        resolveIdentity: async () => ({ ok: false, cause: 'no_session', warnings: [] }),
        startRedeploy: () => assert.fail('no redeploy'),
        onSkipped: async () => { order.push('skipped:start'); await gate; order.push('skipped:end'); },
        log: recordingLog(),
    });
    const res = fakeRes();
    res.json = function (b) { order.push('responded'); this.body = b; return this; };
    const done = handler(pushReq(), res);
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(order, ['responded', 'skipped:start'], 'GitHub already has its answer while the alert is pending');
    release();
    await done;
    assert.deepEqual(order, ['responded', 'skipped:start', 'skipped:end']);
});

test('a failing onSkipped does not break the webhook response', async () => {
    const { handler, log } = setup({ resolved: { ok: false, cause: 'no_session', warnings: [] }, skippedThrows: true });
    const res = await call(handler, pushReq());
    assert.equal(res.statusCode, 200);
    assert.ok(log.lines.some(([l, m]) => l === 'error' && /Recording \/ reporting a skipped push failed/.test(m)));
});

test('not-allowed owner and other branches never reach onSkipped', async () => {
    const a = setup({ deployment: deploymentOf(OTHER), resolved: { ok: false, cause: 'no_session', warnings: [] } });
    await call(a.handler, pushReq());
    const b = setup({ resolved: { ok: false, cause: 'no_session', warnings: [] } });
    await call(b.handler, pushReq({ ref: 'refs/heads/dev' }));
    assert.deepEqual([...a.calls.skipped, ...b.calls.skipped], []);
});

test('project busy → queued message', async () => {
    const { handler } = setup({ state: 'queued' });
    assert.match((await call(handler, pushReq())).body.message, /deployed right after it/);
});

// --- background / queued run -------------------------------------------------

function bgDeps(deployment, { resolved = { ok: true, warnings: [], identity: { id: OWNER, source: 'session' } } } = {}) {
    const calls = { runRedeploy: [], getIdentity: [], skipped: [], warnings: [] };
    const log = recordingLog();
    return {
        calls, log,
        deps: {
            deploymentId: 214,
            loadDeployment: async () => deployment,
            isOwnerAllowed: (id) => String(id) === OWNER,
            resolveIdentity: async (d) => { calls.getIdentity.push(d.github_user_id); return resolved; },
            runRedeploy: async (ident, d, opts) => { calls.runRedeploy.push([ident, d.id, opts]); },
            onSkipped: async (args) => { calls.skipped.push(args); },
            onWarnings: async (args) => { calls.warnings.push(args); },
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
    assert.deepEqual(calls.runRedeploy, [[{ id: OWNER, source: 'session' }, 214, { triggeredBy: 'webhook' }]]);
    assert.deepEqual(calls.warnings, []);
});

test('queued push: deleted project does nothing; no credentials → skipped and reported', async () => {
    assert.equal(await runWebhookRedeploy(bgDeps(null).deps), 'gone');
    const { deps, calls } = bgDeps(deploymentOf(OWNER), { resolved: { ok: false, cause: 'no_session', warnings: [] } });
    assert.equal(await runWebhookRedeploy(deps), 'skipped');
    assert.deepEqual(calls.runRedeploy, []);
    assert.equal(calls.skipped.length, 1);
    assert.equal(calls.skipped[0].cause, 'no_session');
    assert.equal(calls.skipped[0].commit, null);
});

test('queued push: deploy-token warnings are reported, and the redeploy still runs with the fallback', async () => {
    const resolved = { ok: true, warnings: ['deploy_token_rejected'], identity: { id: OWNER, source: 'public' } };
    const { deps, calls } = bgDeps(deploymentOf(OWNER), { resolved });
    assert.equal(await runWebhookRedeploy(deps), 'deployed');
    assert.deepEqual(calls.warnings.map((w) => [w.warnings, w.source]), [[['deploy_token_rejected'], 'public']]);
    assert.equal(calls.runRedeploy.length, 1);
});

test('queued push: warnings with no fallback are reported with source null, then skipped', async () => {
    const { deps, calls } = bgDeps(deploymentOf(OWNER), { resolved: { ok: false, cause: 'session_token_rejected', warnings: ['deploy_token_no_access'] } });
    deps.onWarnings = async () => { throw new Error('telegram down'); };
    assert.equal(await runWebhookRedeploy(deps), 'skipped', 'a failing warning report does not stop the skip handling');
    assert.equal(calls.skipped[0].cause, 'session_token_rejected');
});
