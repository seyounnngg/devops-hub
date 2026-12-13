const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRedeployAlerts } = require('../utils/redeployAlerts');
const { expiryNotice, skipMessage, tokenWarningMessage, parseDate } = require('../utils/webhookAlerts');
const { createNotifier } = require('../utils/notify');
const hubState = require('../utils/hubState');

const quiet = { warn() {}, error() {}, log() {} };
const DEPLOYMENT = { id: 214, project_name: 'study', branch: 'main', github_user_id: 271898647 };

function fakeState({ pending = [] } = {}) {
    const sent = new Set();
    const calls = { recorded: [], taken: [], once: [] };
    return {
        calls, sent,
        state: {
            recordPendingRedeploy: async (a) => { calls.recorded.push(a); },
            takePendingRedeploys: async (id) => { calls.taken.push(id); const p = pending; pending = []; return p; },
            notifyOnce: async (key, text) => {
                calls.once.push([key, text]);
                if (sent.has(key)) return false;
                sent.add(key);
                return true;
            },
            scrubExpiredSessionTokens: async () => 3,
        },
    };
}

function alertsWith(opts = {}) {
    const texts = [];
    const fs = fakeState(opts);
    const a = createRedeployAlerts({ state: fs.state, notify: async (t) => { texts.push(t); return true; }, log: quiet, ...opts.extra });
    return { a, texts, ...fs };
}

// --- messages ----------------------------------------------------------------

test('skip message names the project, cause, branch and short commit', () => {
    const t = skipMessage(DEPLOYMENT, 'no_session', 'fca3af4041226485a87747d9f16daf9256558c7e');
    assert.match(t, /study 자동 재배포를 건너뛰었어요/);
    assert.match(t, /로그인 세션이 없어요/);
    assert.match(t, /push: main fca3af4$/m);
    assert.match(t, /다시 로그인하면/);
    assert.match(skipMessage(DEPLOYMENT, 'session_token_rejected', null), /거부했어요/);
    assert.match(skipMessage(DEPLOYMENT, 'github_unreachable', 'not-a-sha'), /push: main$/m);
});

test('token warning says how this redeploy went', () => {
    assert.match(tokenWarningMessage(DEPLOYMENT, 'deploy_token_rejected', 'session'), /세션 토큰으로 진행/);
    assert.match(tokenWarningMessage(DEPLOYMENT, 'deploy_token_no_access', 'public'), /토큰 없이/);
    assert.match(tokenWarningMessage(DEPLOYMENT, 'deploy_token_no_access', null), /진행하지 못했어요/);
});

// --- skipped push / warnings / resume ----------------------------------------

test('onSkipped records the push and sends one alert', async () => {
    const { a, texts, calls } = alertsWith();
    await a.onSkipped({ deployment: DEPLOYMENT, cause: 'no_session', commit: 'abc1234' });
    assert.deepEqual(calls.recorded, [{ deploymentId: 214, githubUserId: 271898647, cause: 'no_session', commit: 'abc1234' }]);
    assert.equal(texts.length, 1);
});

test('onWarnings: one alert per warning, project and day', async () => {
    let now = new Date('2026-12-13T10:00:00Z');
    const fs = fakeState();
    const texts = [];
    const notify = async (t) => { texts.push(t); return true; };
    const a = createRedeployAlerts({ state: { ...fs.state, notifyOnce: (k, t) => hubState.notifyOnce(memPool(fs.sent), notify, k, t) }, notify, now: () => now, log: quiet });
    await a.onWarnings({ deployment: DEPLOYMENT, warnings: ['deploy_token_rejected'], source: 'session' });
    assert.equal(texts.length, 1);
    await a.onWarnings({ deployment: DEPLOYMENT, warnings: ['deploy_token_rejected'], source: 'session' });
    assert.equal(texts.length, 1, 'same project, same day: once');
    await a.onWarnings({ deployment: { ...DEPLOYMENT, id: 7, project_name: 'gotgot' }, warnings: ['deploy_token_rejected'], source: 'session' });
    assert.equal(texts.length, 2, 'another project gets its own alert the same day');
    now = new Date('2026-12-14T10:00:00Z');
    await a.onWarnings({ deployment: DEPLOYMENT, warnings: ['deploy_token_rejected'], source: 'session' });
    assert.equal(texts.length, 3);
});

test('resumeAfterLogin starts every skipped push and says so once', async () => {
    const pending = [{ deploymentId: 214, projectName: 'study' }, { deploymentId: 9, projectName: 'inbox-bot' }];
    const { a, texts } = alertsWith({ pending });
    const started = [];
    const r = await a.resumeAfterLogin('271898647', (id) => { started.push(id); return 'started'; });
    assert.deepEqual(started, [214, 9]);
    assert.equal(r.length, 2);
    assert.deepEqual(texts, ['▶️ Hub: 로그인 확인 — 건너뛰었던 재배포를 시작해요: study, inbox-bot']);
    assert.deepEqual(await a.resumeAfterLogin('271898647', () => assert.fail('nothing left')), []);
    assert.equal(texts.length, 1, 'no alert when nothing was pending');
});

// --- token expiry --------------------------------------------------------------

test('parseDate accepts real YYYY-MM-DD dates only', () => {
    assert.equal(parseDate('2027-03-01'), Date.UTC(2027, 2, 1));
    for (const bad of ['', '2027-02-30', '27-03-01', '2027/03/01', 'soon', null]) assert.equal(parseDate(bad), null, String(bad));
});

test('expiry reminders at 30/14/7/3/1/0 days, counted in Seoul time', () => {
    const at = (iso) => expiryNotice({ expires: '2027-03-31', now: new Date(iso) });
    assert.equal(at('2027-02-27T00:00:00Z'), null, '32 days left');
    assert.equal(at('2027-03-01T00:00:00Z').key, 'deploy-token-expiry:2027-03-31:30');
    assert.match(at('2027-03-01T00:00:00Z').text, /30일 뒤\(2027-03-31\)/);
    assert.equal(at('2027-03-10T00:00:00Z').key, 'deploy-token-expiry:2027-03-31:30', '21 days left: still the 30-day notice');
    assert.equal(at('2027-03-17T00:00:00Z').key, 'deploy-token-expiry:2027-03-31:14');
    assert.equal(at('2027-03-30T00:00:00Z').key, 'deploy-token-expiry:2027-03-31:1');
    // 2027-03-30 16:00 UTC is already 03-31 in Seoul
    assert.equal(at('2027-03-30T16:00:00Z').key, 'deploy-token-expiry:2027-03-31:0');
    assert.match(at('2027-03-31T03:00:00Z').text, /오늘/);
    assert.equal(at('2027-04-01T03:00:00Z').key, 'deploy-token-expiry:2027-03-31:expired');
    assert.ok(expiryNotice({ expires: 'soon', now: new Date() }).error);
});

test('checkTokenExpiry sends each reminder once; off without a token or date', async () => {
    let now = new Date('2027-03-01T00:00:00Z');
    const { a, texts } = (() => {
        const texts = [];
        const fs = fakeState();
        const notify = async (t) => { texts.push(t); return true; };
        const a = createRedeployAlerts({
            state: { ...fs.state, notifyOnce: async (k, t) => (fs.sent.has(k) ? false : (fs.sent.add(k), notify(t))) },
            notify, deployToken: 'pat', deployTokenExpires: '2027-03-31', now: () => now, log: quiet,
        });
        return { a, texts };
    })();
    assert.equal(await a.checkTokenExpiry(), 'deploy-token-expiry:2027-03-31:30');
    assert.equal(await a.checkTokenExpiry(), null);
    now = new Date('2027-03-18T00:00:00Z');
    assert.equal(await a.checkTokenExpiry(), 'deploy-token-expiry:2027-03-31:14');
    assert.equal(texts.length, 2);

    const none = alertsWith({ extra: { deployTokenExpires: '2027-03-31' } });
    assert.equal(await none.a.checkTokenExpiry(), null);
    const noDate = alertsWith({ extra: { deployToken: 'pat' } });
    assert.equal(await noDate.a.checkTokenExpiry(), null);
    const badDate = alertsWith({ extra: { deployToken: 'pat', deployTokenExpires: '31/03/2027' } });
    assert.equal(await badDate.a.checkTokenExpiry(), null);
    assert.deepEqual([...none.texts, ...noDate.texts, ...badDate.texts], []);
});

test('scrubSessions returns the number of scrubbed rows', async () => {
    const { a } = alertsWith();
    assert.equal(await a.scrubSessions(), 3);
});

// --- hubState against a recording fake pool ------------------------------------

function memPool(sent = new Set()) {
    const log = [];
    return {
        log,
        async execute(sql, params = []) {
            const s = sql.replace(/\s+/g, ' ').trim();
            log.push([s, params]);
            if (s.startsWith('INSERT IGNORE INTO hub_notices')) {
                if (sent.has(params[0])) return [{ affectedRows: 0 }];
                sent.add(params[0]);
                return [{ affectedRows: 1 }];
            }
            if (s.startsWith('DELETE FROM hub_notices')) { sent.delete(params[0]); return [{ affectedRows: 1 }]; }
            if (s.startsWith('SELECT p.deployment_id')) {
                return [[{ deployment_id: 214, project_name: 'study' }, { deployment_id: 5, project_name: null }, { deployment_id: 7, project_name: 'gotgot' }]];
            }
            if (s.startsWith('DELETE FROM pending_redeploys WHERE deployment_id = ? AND')) return [{ affectedRows: params[0] === 7 ? 0 : 1 }];
            if (s.startsWith('INSERT INTO pending_redeploys')) return [{ affectedRows: 1 }];
            if (s.startsWith('UPDATE user_sessions SET github_access_token = NULL')) return [{ affectedRows: 2 }];
            if (s.startsWith('CREATE TABLE IF NOT EXISTS')) return [{}];
            throw new Error(`unexpected ${s}`);
        },
    };
}

test('notifyOnce: claims the key first, releases it when the send fails', async () => {
    const sent = new Set();
    const pool = memPool(sent);
    let ok = false;
    let sends = 0;
    const notify = async () => { sends++; return ok; };
    assert.equal(await hubState.notifyOnce(pool, notify, 'k', 't'), false);
    assert.equal(sent.has('k'), false, 'failed send → key released for a retry');
    ok = true;
    assert.equal(await hubState.notifyOnce(pool, notify, 'k', 't'), true);
    assert.equal(await hubState.notifyOnce(pool, notify, 'k', 't'), false);
    assert.equal(sends, 2, 'a claimed key is not sent again');
});

test('takePendingRedeploys resumes only rows it deleted itself, and drops deleted projects', async () => {
    const pool = memPool();
    // 214: taken; 5: project gone (row still removed); 7: another login deleted it first
    assert.deepEqual(await hubState.takePendingRedeploys(pool, '271898647'), [{ deploymentId: 214, projectName: 'study' }]);
    const dels = pool.log.filter(([s]) => s.startsWith('DELETE FROM pending_redeploys'));
    assert.deepEqual(dels.map(([, p]) => p), [[214, '271898647'], [5, '271898647'], [7, '271898647']]);
});

test('recordPendingRedeploy upserts; scrub only touches expired rows; tables are created idempotently', async () => {
    const pool = memPool();
    await hubState.recordPendingRedeploy(pool, { deploymentId: 214, githubUserId: 1, cause: 'no_session', commit: undefined });
    assert.match(pool.log[0][0], /ON DUPLICATE KEY UPDATE .*commit_hash = COALESCE\(VALUES\(commit_hash\), commit_hash\)/);
    assert.deepEqual(pool.log[0][1], [214, 1, 'no_session', null]);
    assert.equal(await hubState.scrubExpiredSessionTokens(pool), 2);
    assert.match(pool.log[1][0], /WHERE expires_at <= NOW\(\) AND github_access_token IS NOT NULL/);
    await hubState.ensureTables(pool);
    assert.equal(pool.log.filter(([s]) => s.startsWith('CREATE TABLE IF NOT EXISTS')).length, 2);
});

// --- notifier -------------------------------------------------------------------

test('notifier: off without url+token, sends bearer JSON, never throws', async () => {
    const posts = [];
    const off = createNotifier({ url: 'https://x/api/notify', token: '', post: async () => assert.fail('no post') });
    assert.equal(off.enabled, false);
    assert.equal(await off.notify('hi'), false);

    const on = createNotifier({ url: 'https://x/api/notify', token: 'tok', post: async (...a) => { posts.push(a); return {}; } });
    assert.equal(await on.notify('hi'), true);
    assert.deepEqual(posts[0][0], 'https://x/api/notify');
    assert.deepEqual(posts[0][1], { text: 'hi' });
    assert.equal(posts[0][2].headers.Authorization, 'Bearer tok');

    const errors = [];
    const failing = createNotifier({
        url: 'https://x/api/notify', token: 'secret-tok',
        post: async () => { throw Object.assign(new Error('Request failed'), { response: { status: 502 }, config: { headers: { Authorization: 'Bearer secret-tok' } } }); },
        log: { error: (m) => errors.push(m) },
    });
    assert.equal(await failing.notify('hi'), false);
    assert.deepEqual(errors, ['[notify] Alert not sent (HTTP 502)']);
});
