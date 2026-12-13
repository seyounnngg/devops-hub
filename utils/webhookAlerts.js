/**
 * K45: alert texts (sent to Telegram via utils/notify.js) and the
 * DEPLOY_GITHUB_TOKEN expiry reminder. Plain text: inbox-bot sends it as is.
 */

const SKIP_CAUSES = {
    no_session: 'Hub 로그인 세션이 없어요 (세션은 로그인 후 1일).',
    session_token_rejected: 'GitHub이 저장된 로그인 토큰을 거부했어요 (Hub 앱 권한 취소 등).',
    github_unreachable: 'GitHub API에 연결하지 못했거나 오류가 났어요 (네트워크, 5xx, 호출 한도 등).',
};

const TOKEN_WARNINGS = {
    deploy_token_rejected: 'GitHub이 DEPLOY_GITHUB_TOKEN을 거부했어요 (만료되었거나 삭제됨).',
    deploy_token_no_access: 'DEPLOY_GITHUB_TOKEN이 이 저장소를 볼 수 없어요 (토큰의 Repository access에 추가 필요).',
    deploy_token_other_user: 'DEPLOY_GITHUB_TOKEN이 이 프로젝트 주인의 토큰이 아니에요.',
    deploy_token_unreachable: 'DEPLOY_GITHUB_TOKEN을 확인하는 중 GitHub API에 연결하지 못했거나 오류가 났어요.',
};

function shortSha(sha) {
    return typeof sha === 'string' && /^[0-9a-f]{7,40}$/i.test(sha) ? sha.slice(0, 7) : null;
}

function skipMessage(deployment, cause, commit) {
    const sha = shortSha(commit);
    return [
        `⚠️ Hub: ${deployment.project_name} 자동 재배포를 건너뛰었어요`,
        `원인: ${SKIP_CAUSES[cause] || cause}`,
        `push: ${deployment.branch}${sha ? ` ${sha}` : ''}`,
        '→ Hub에 다시 로그인하면 이 재배포를 자동으로 실행해요.',
    ].join('\n');
}

function tokenWarningMessage(deployment, warning, usedSource) {
    const fallback = { session: '로그인 세션 토큰으로', public: '토큰 없이(공개 저장소)' }[usedSource];
    return [
        `⚠️ Hub: ${TOKEN_WARNINGS[warning] || warning}`,
        `프로젝트: ${deployment.project_name}`,
        fallback ? `이번 재배포는 ${fallback} 진행했어요.` : '이번 재배포는 진행하지 못했어요.',
    ].join('\n');
}

function resumeMessage(projectNames) {
    return `▶️ Hub: 로그인 확인 — 건너뛰었던 재배포를 시작해요: ${projectNames.join(', ')}`;
}

const EXPIRY_THRESHOLDS = [30, 14, 7, 3, 1, 0]; // days left at which to remind (once each)
const DAY_MS = 24 * 60 * 60 * 1000;

/** 'YYYY-MM-DD' → UTC midnight ms, or null if not a real date. */
function parseDate(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || '').trim());
    if (!m) return null;
    const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const d = new Date(ms);
    return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? ms : null;
}

/**
 * Which expiry reminder (if any) is due today. Each threshold yields one key,
 * so a reminder goes out once per threshold even across restarts (the caller
 * remembers sent keys). Days are counted in Asia/Seoul, like the user's day.
 * @returns {{key: string, text: string} | {error: string} | null}
 */
function expiryNotice({ expires, now = new Date() }) {
    const expMs = parseDate(expires);
    if (expMs === null) return { error: `DEPLOY_GITHUB_TOKEN_EXPIRES is not a YYYY-MM-DD date: "${expires}"` };
    const seoul = new Date(now.getTime() + 9 * 60 * 60 * 1000);
    const todayMs = Date.UTC(seoul.getUTCFullYear(), seoul.getUTCMonth(), seoul.getUTCDate());
    const daysLeft = Math.round((expMs - todayMs) / DAY_MS);
    const date = String(expires).trim();
    if (daysLeft < 0) {
        return {
            key: `deploy-token-expiry:${date}:expired`,
            text: `⛔ Hub: DEPLOY_GITHUB_TOKEN이 ${date}에 만료되었어요. 웹훅 재배포는 로그인 세션 토큰이나 공개 저장소일 때만 돼요. 새 토큰을 만들어 Hub env의 DEPLOY_GITHUB_TOKEN과 DEPLOY_GITHUB_TOKEN_EXPIRES를 바꿔 주세요.`,
        };
    }
    const due = EXPIRY_THRESHOLDS.filter((t) => daysLeft <= t);
    if (due.length === 0) return null;
    const t = Math.min(...due);
    return {
        key: `deploy-token-expiry:${date}:${t}`,
        text: daysLeft === 0
            ? `⏰ Hub: DEPLOY_GITHUB_TOKEN이 오늘(${date}) 만료돼요. 새 토큰으로 바꿔 주세요.`
            : `⏰ Hub: DEPLOY_GITHUB_TOKEN이 ${daysLeft}일 뒤(${date}) 만료돼요. 새 토큰을 만들어 Hub env를 바꿔 주세요.`,
    };
}

module.exports = { skipMessage, tokenWarningMessage, resumeMessage, expiryNotice, parseDate, SKIP_CAUSES, TOKEN_WARNINGS };
