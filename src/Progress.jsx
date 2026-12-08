import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getLogs } from "./api";
import { Button, Container, Icon, StatusBadge, cx, slugify, stripProtocol } from "./components/ui";
import LogViewer from "./components/LogViewer";

function formatElapsed(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}

function Progress() {
    const navigate = useNavigate();
    const [logs, setLogs] = useState([]);
    const [startedAt] = useState(() => Date.now());
    const [now, setNow] = useState(() => Date.now());

    const projectName = localStorage.getItem("currentProject") || "your project";

    // Only the logs of the *current* attempt: everything after the last "Deployment started"
    // marker, so earlier attempts with the same project name don't bleed in.
    const lastStartIdx = logs.reduce((last, log, idx) =>
        typeof log === 'string' && (log.includes('🚀 Deployment started') || log.includes('Deployment started (serviceType'))
            ? idx : last, -1);
    const currentRunLogs = lastStartIdx >= 0 ? logs.slice(lastStartIdx).filter(l => typeof l === 'string') : [];

    const hasFailed = currentRunLogs.some(log => {
        const lower = log.toLowerCase();
        return log.includes('❌') || lower.includes('deployment failed') || lower.includes('error during deployment');
    });
    const hasSucceeded = !hasFailed && currentRunLogs.some(log => log.includes("Deployment process completed"));
    const done = hasFailed || hasSucceeded;

    useEffect(() => {
        const name = localStorage.getItem("currentProject");
        let stopped = false;
        async function fetchLogs() {
            try {
                const data = await getLogs(name);
                if (!stopped) setLogs(Array.isArray(data) ? data : []);
            } catch (error) {
                console.error(error);
            }
        }
        fetchLogs();
        const interval = setInterval(fetchLogs, 1000);
        return () => { stopped = true; clearInterval(interval); };
    }, []);

    // Tick the duration clock until the build finishes; it then freezes at the last tick.
    useEffect(() => {
        if (done) return;
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, [done]);

    // The deployer's own final log line is the most reliable source for the URL.
    let serviceUrl = null;
    for (let i = currentRunLogs.length - 1; i >= 0; i--) {
        const m = currentRunLogs[i].match(/Final access URL:\s*(https?:\/\/\S+)/i)
            || currentRunLogs[i].match(/accessible at:\s*(https?:\/\/\S+)/i);
        if (m) { serviceUrl = m[1]; break; }
    }
    if (!serviceUrl) serviceUrl = `https://${slugify(projectName)}.hgu.app`;

    const status = hasFailed ? 'failed' : hasSucceeded ? 'running' : 'building';
    const elapsed = now - startedAt;

    return (
        <>
            <div className="border-b border-line">
                <Container className="py-8 sm:py-10">
                    <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
                        <div className="min-w-0">
                            <div className="mb-2 text-13 text-neutral-500">
                                {done ? (hasSucceeded ? 'Deployment complete' : 'Deployment failed') : 'Deploying'}
                            </div>
                            <h1 className="truncate text-[28px] font-semibold leading-tight tracking-[-0.03em] text-white sm:text-[32px]">
                                {projectName}
                            </h1>
                        </div>
                        <dl className="flex gap-8 text-13">
                            <div>
                                <dt className="mb-1 text-neutral-500">Status</dt>
                                <dd><StatusBadge status={status} /></dd>
                            </div>
                            <div>
                                <dt className="mb-1 text-neutral-500">Duration</dt>
                                <dd className="font-mono text-neutral-200 tabular-nums">{done && elapsed < 1000 ? "—" : formatElapsed(elapsed)}</dd>
                            </div>
                        </dl>
                    </div>

                    {/* Indeterminate progress rail while building */}
                    <div className="mt-6 h-[2px] overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                            className={cx(
                                'h-full rounded-full transition-all duration-500',
                                hasFailed ? 'w-full bg-red-500' : hasSucceeded ? 'w-full bg-emerald-500' : 'w-1/3 animate-indeterminate bg-gradient-to-r from-transparent via-white/70 to-transparent',
                            )}
                        />
                    </div>
                </Container>
            </div>

            <Container className="space-y-6 pt-8">
                {hasSucceeded && (
                    <div className="animate-fade-in overflow-hidden rounded-lg border border-line bg-bg-raised">
                        <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                            <div className="flex min-w-0 items-center gap-4">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400 ring-1 ring-emerald-500/25">
                                    <Icon.Check size={18} strokeWidth={2} />
                                </div>
                                <div className="min-w-0">
                                    <div className="text-base font-semibold text-white">Congratulations — it's live.</div>
                                    <a href={serviceUrl} target="_blank" rel="noopener noreferrer" className="block truncate text-13 text-neutral-400 hover:text-white hover:underline hover:underline-offset-2">
                                        {stripProtocol(serviceUrl)}
                                    </a>
                                </div>
                            </div>
                            <div className="flex gap-2">
                                <Button onClick={() => navigate('/detail')}>Go to Project</Button>
                                <Button variant="primary" as="a" href={serviceUrl} target="_blank" rel="noopener noreferrer">
                                    Visit <Icon.External size={13} />
                                </Button>
                            </div>
                        </div>
                    </div>
                )}

                {hasFailed && (
                    <div className="flex animate-fade-in flex-col gap-4 rounded-lg border border-red-500/25 bg-red-500/[0.05] p-5 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <div className="text-sm font-semibold text-red-200">The build failed</div>
                            <div className="mt-0.5 text-13 text-red-200/70">Lines highlighted in red below usually point to the cause.</div>
                        </div>
                        <div className="flex gap-2">
                            <Button onClick={() => navigate('/dashboard')}>Dashboard</Button>
                            <Button variant="primary" onClick={() => navigate('/detail')}>Project Settings</Button>
                        </div>
                    </div>
                )}

                <LogViewer logs={currentRunLogs} live={!done} title={done ? "Build Logs" : "Building"} />

                {!done && (
                    <p className="text-center text-13 text-neutral-500">
                        You can leave this page — the build keeps running. Find it later under <button onClick={() => navigate('/dashboard')} className="text-neutral-300 underline-offset-2 hover:underline">Overview</button>.
                    </p>
                )}
            </Container>
        </>
    );
}

export default Progress;
