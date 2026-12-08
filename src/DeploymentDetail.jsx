import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    getLogs, getDeployments, getDeployment, deleteDeployment, updateEnvVars, updateVolumePath,
    addCustomDomain, removeCustomDomain, redeployProject, rollbackToBuild, getBuildHistory,
    stopDeployment, restartDeployment,
} from "./api";
import {
    Button, Container, CopyButton, EmptyState, Icon, InlineMessage, Menu, MenuItem, MenuSeparator,
    Section, Skeleton, StatusBadge, StatusDot, Tag, cx, deploymentUrl, fullDate, relativeTime, stripProtocol, useConfirm,
} from "./components/ui";
import EnvVarEditor, { rowsToEnvObject } from "./components/EnvVarEditor";
import LogViewer from "./components/LogViewer";

const TABS = ['Overview', 'Deployments', 'Logs', 'Settings'];
const TERMINAL_STATUSES = ['running', 'completed', 'failed', 'stopped'];

function Field({ label, children }) {
    return (
        <div className="min-w-0">
            <div className="mb-1.5 text-13 text-neutral-500">{label}</div>
            <div className="min-w-0 text-sm text-neutral-100">{children}</div>
        </div>
    );
}

function DeploymentDetail() {
    const navigate = useNavigate();
    const confirm = useConfirm();
    const [tab, setTab] = useState('Overview');

    const [logs, setLogs] = useState([]);
    const [deployment, setDeployment] = useState(null);
    const [notFound, setNotFound] = useState(false);

    const [envVarRows, setEnvVarRows] = useState([]);
    // Saved settings are copied into the editable fields once per deployment id — not on
    // every poll tick, so polling doesn't overwrite whatever the user is typing.
    const formsLoadedFor = useRef(null);
    const [savingEnvVars, setSavingEnvVars] = useState(false);
    const [envSaveMessage, setEnvSaveMessage] = useState(null);

    const [domainInput, setDomainInput] = useState('');
    const [domainBusy, setDomainBusy] = useState(false);
    const [domainMessage, setDomainMessage] = useState(null);

    const [volumePathInput, setVolumePathInput] = useState('');
    const [savingVolumePath, setSavingVolumePath] = useState(false);
    const [volumeSaveMessage, setVolumeSaveMessage] = useState(null);

    const [builds, setBuilds] = useState([]);
    const [redeploying, setRedeploying] = useState(false);
    const [redeployMessage, setRedeployMessage] = useState('');
    const [powerBusy, setPowerBusy] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [deleteMessage, setDeleteMessage] = useState('');
    // Bumping this restarts the polling loop: it stops once the deployment reaches a
    // terminal status, but a fresh redeploy needs live progress again even though the
    // *old* container keeps reporting 'running' until the swap happens.
    const [pollNonce, setPollNonce] = useState(0);

    const projectName = localStorage.getItem("currentProject");

    useEffect(() => {
        if (!projectName) return;
        let interval = null;

        async function fetchData() {
            try {
                const newLogs = await getLogs(projectName);
                setLogs(Array.isArray(newLogs) ? newLogs : []);

                const allDeps = await getDeployments();
                const current = allDeps.find(d => d.project_name === projectName);
                if (!current) {
                    setNotFound(true);
                    return;
                }
                let detailData = current;
                try {
                    detailData = await getDeployment(current.id);
                } catch {
                    // fall back to the list entry
                }
                setDeployment(detailData);
                setNotFound(false);

                if (formsLoadedFor.current !== detailData.id) {
                    formsLoadedFor.current = detailData.id;
                    let parsed;
                    try {
                        parsed = detailData.env_vars ? JSON.parse(detailData.env_vars) : {};
                    } catch {
                        parsed = {};
                    }
                    setEnvVarRows(Object.entries(parsed || {}).map(([key, value]) => ({ key, value })));
                    setVolumePathInput(detailData.volume_path || '');
                }

                if (TERMINAL_STATUSES.includes(detailData.status) && interval) {
                    clearInterval(interval);
                    interval = null;
                }
            } catch (error) {
                console.error(error);
            }
        }

        fetchData();
        interval = setInterval(fetchData, 3500);
        return () => { if (interval) clearInterval(interval); };
    }, [projectName, pollNonce]);

    // Refresh build history whenever the status changes (initial load + after each redeploy/rollback).
    useEffect(() => {
        if (!deployment?.id) return;
        getBuildHistory(deployment.id).then(b => setBuilds(Array.isArray(b) ? b : [])).catch(() => {});
    }, [deployment?.id, deployment?.status]);

    async function startRebuild(fn, failText) {
        setRedeploying(true);
        setRedeployMessage('');
        setLogs([]);
        setPollNonce(n => n + 1);
        setTab('Logs');
        try {
            await fn();
        } catch (e) {
            setRedeployMessage(e.message || failText);
        } finally {
            setRedeploying(false);
        }
    }

    async function handleRedeploy() {
        if (!deployment?.id || redeploying) return;
        const ok = await confirm({
            title: 'Redeploy',
            description: `Build ${deployment.project_name} from the latest commit on ${deployment.branch || 'its branch'} and swap it in once it's ready. The current version keeps serving until then.`,
            confirmLabel: 'Redeploy',
        });
        if (!ok) return;
        startRebuild(() => redeployProject(deployment.id), 'Redeploy failed to start.');
    }

    async function handleRollback(build) {
        if (!deployment?.id || redeploying) return;
        const ok = await confirm({
            title: 'Roll back to this deployment?',
            description: `This rebuilds commit ${build.commit_hash} and swaps it in for the current version.`,
            confirmLabel: 'Roll Back',
        });
        if (!ok) return;
        startRebuild(() => rollbackToBuild(deployment.id, build.id), 'Rollback failed to start.');
    }

    async function handlePower() {
        if (!deployment?.id || powerBusy) return;
        const stopping = deployment.status === 'running';
        if (stopping) {
            const ok = await confirm({
                title: `Stop ${deployment.project_name}?`,
                description: 'The container stops and the URL stops responding until you start it again.',
                confirmLabel: 'Stop',
                tone: 'danger',
            });
            if (!ok) return;
        }
        setPowerBusy(true);
        try {
            if (stopping) await stopDeployment(deployment.id);
            else await restartDeployment(deployment.id);
            setDeployment(d => ({ ...d, status: stopping ? 'stopped' : 'running' }));
        } catch (e) {
            setRedeployMessage(e.message || 'Action failed.');
        } finally {
            setPowerBusy(false);
        }
    }

    async function handleSaveEnvVars() {
        if (!deployment?.id) return;
        setSavingEnvVars(true);
        setEnvSaveMessage(null);
        try {
            const envVars = rowsToEnvObject(envVarRows);
            await updateEnvVars(deployment.id, Object.keys(envVars).length > 0 ? envVars : null);
            setEnvSaveMessage({ tone: 'green', text: 'Saved. Redeploy to apply.' });
        } catch (e) {
            setEnvSaveMessage({ tone: 'red', text: e.message || 'Failed to save.' });
        } finally {
            setSavingEnvVars(false);
        }
    }

    async function handleSaveVolumePath() {
        if (!deployment?.id) return;
        setSavingVolumePath(true);
        setVolumeSaveMessage(null);
        try {
            await updateVolumePath(deployment.id, volumePathInput.trim() || null);
            setVolumeSaveMessage({ tone: 'green', text: 'Saved. Redeploy to apply.' });
        } catch (e) {
            setVolumeSaveMessage({ tone: 'red', text: e.message || 'Failed to save.' });
        } finally {
            setSavingVolumePath(false);
        }
    }

    async function handleConnectDomain() {
        if (!deployment?.id || !domainInput.trim()) return;
        setDomainBusy(true);
        setDomainMessage(null);
        try {
            const domain = domainInput.trim();
            const result = await addCustomDomain(deployment.id, domain);
            setDeployment(d => ({ ...d, custom_domain: domain }));
            setDomainInput('');
            setDomainMessage(result.url?.startsWith('https')
                ? { tone: 'green', text: 'Connected with SSL.' }
                : { tone: 'neutral', text: 'Connected over HTTP — SSL not attached yet. Check DNS and try again.' });
        } catch (e) {
            setDomainMessage({ tone: 'red', text: e.message || 'Failed to connect. Make sure its DNS points to this server.' });
        } finally {
            setDomainBusy(false);
        }
    }

    async function handleRemoveDomain() {
        if (!deployment?.id) return;
        const ok = await confirm({
            title: `Remove ${deployment.custom_domain}?`,
            description: 'The domain will stop pointing at this project. Your hgu.app subdomain keeps working.',
            confirmLabel: 'Remove',
            tone: 'danger',
        });
        if (!ok) return;
        setDomainBusy(true);
        setDomainMessage(null);
        try {
            await removeCustomDomain(deployment.id);
            setDeployment(d => ({ ...d, custom_domain: null }));
        } catch (e) {
            setDomainMessage({ tone: 'red', text: e.message || 'Failed to remove domain.' });
        } finally {
            setDomainBusy(false);
        }
    }

    async function handleDelete() {
        if (deleting) return;
        const ok = await confirm({
            title: 'Delete Project',
            description: 'This permanently removes the container, its subdomain, custom domain and deployment history.',
            confirmText: projectName,
            confirmLabel: 'Delete',
            tone: 'danger',
        });
        if (!ok) return;
        setDeleting(true);
        setDeleteMessage('');
        try {
            if (deployment?.id) await deleteDeployment(deployment.id);
            navigate('/dashboard');
        } catch (e) {
            // e.g. 409 while a redeploy/rollback is running — the project was NOT deleted.
            console.error(e);
            setDeleteMessage(e.message || 'Delete failed.');
        } finally {
            setDeleting(false);
        }
    }

    if (!projectName || notFound) {
        return (
            <Container className="pt-16">
                <EmptyState
                    icon={<Icon.Globe size={18} />}
                    title={notFound ? 'Project not found' : 'No project selected'}
                    description={notFound ? `“${projectName}” doesn't exist or was deleted.` : 'Pick a project from the overview.'}
                    action={<Button variant="primary" onClick={() => navigate('/dashboard')}>Back to Overview</Button>}
                />
            </Container>
        );
    }

    const url = deploymentUrl(deployment || { project_name: projectName });
    const isBuilding = !deployment || deployment.status === 'pending' || deployment.status === 'building';
    const isFailed = deployment
        ? deployment.status === 'failed'
        : logs.some(l => typeof l === 'string' && l.includes('❌'));
    const isLive = deployment?.status === 'running' || deployment?.status === 'completed';
    const currentBuild = builds.find(b => b.status === 'success');

    return (
        <>
            {/* Project header */}
            <div className="border-b border-line">
                <Container className="pt-8 sm:pt-10">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                            <button onClick={() => navigate('/dashboard')} className="mb-3 inline-flex items-center gap-1.5 text-13 text-neutral-400 transition hover:text-neutral-100">
                                <Icon.ArrowLeft size={14} /> Overview
                            </button>
                            <h1 className="truncate text-[28px] font-semibold leading-tight tracking-[-0.03em] text-white sm:text-[32px]">{projectName}</h1>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            {deployment?.branch && (
                                <Button onClick={handleRedeploy} loading={redeploying} disabled={isBuilding}>
                                    {!redeploying && <Icon.Refresh size={14} />} Redeploy
                                </Button>
                            )}
                            <Button
                                variant="primary"
                                as={isLive ? 'a' : 'button'}
                                href={isLive ? url : undefined}
                                target="_blank"
                                rel="noopener noreferrer"
                                disabled={!isLive}
                                className={cx(!isLive && 'pointer-events-none opacity-50')}
                            >
                                Visit <Icon.External size={13} />
                            </Button>
                            <Menu
                                trigger={({ toggle }) => (
                                    <Button size="icon" onClick={toggle} aria-label="More actions"><Icon.Dots size={16} /></Button>
                                )}
                            >
                                {(deployment?.status === 'running' || deployment?.status === 'stopped') && (
                                    <MenuItem
                                        icon={deployment.status === 'running' ? <Icon.Stop size={14} /> : <Icon.Play size={14} />}
                                        onClick={handlePower}
                                        disabled={powerBusy}
                                    >
                                        {deployment.status === 'running' ? 'Stop Container' : 'Start Container'}
                                    </MenuItem>
                                )}
                                <MenuItem icon={<Icon.Refresh size={14} />} onClick={() => setPollNonce(n => n + 1)}>Refresh</MenuItem>
                                <MenuSeparator />
                                <MenuItem tone="danger" icon={<Icon.Trash size={14} />} onClick={handleDelete}>Delete Project</MenuItem>
                            </Menu>
                        </div>
                    </div>

                    <nav className="scrollbar-hide -mb-px -ml-3 mt-6 flex overflow-x-auto" aria-label="Project">
                        {TABS.map(t => (
                            <button
                                key={t}
                                onClick={() => setTab(t)}
                                className={cx(
                                    'relative whitespace-nowrap px-3 pb-3 text-13 transition-colors',
                                    tab === t ? 'text-white' : 'text-neutral-400 hover:text-neutral-100',
                                )}
                            >
                                {t}
                                {t === 'Deployments' && builds.length > 0 && (
                                    <span className="ml-1.5 font-mono text-2xs text-neutral-500">{builds.length}</span>
                                )}
                                {tab === t && <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-white" />}
                            </button>
                        ))}
                    </nav>
                </Container>
            </div>

            <Container className="space-y-6 pt-8">
                {redeployMessage && (
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-red-500/25 bg-red-500/[0.06] px-4 py-3 text-13 text-red-200">
                        {redeployMessage}
                        <button onClick={() => setRedeployMessage('')} className="text-red-200/60 hover:text-red-100" aria-label="Dismiss"><Icon.X size={14} /></button>
                    </div>
                )}
                {deleteMessage && (
                    <div className="rounded-lg border border-red-500/25 bg-red-500/[0.06] px-4 py-3 text-13 text-red-200">
                        Not deleted: {deleteMessage}
                    </div>
                )}

                {/* ---------------- Overview ---------------- */}
                {tab === 'Overview' && (
                    <>
                        <section className="overflow-hidden rounded-lg border border-line bg-bg-raised">
                            <div className="flex items-center justify-between border-b border-line px-5 py-3.5 sm:px-6">
                                <h2 className="text-sm font-semibold text-neutral-100">Production Deployment</h2>
                                <Button size="xs" variant="ghost" onClick={() => setTab('Logs')}>
                                    <Icon.Terminal size={13} /> Build Logs
                                </Button>
                            </div>
                            <div className="grid grid-cols-1 gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
                                {/* Preview tile */}
                                <a
                                    href={isLive ? url : undefined}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={cx(
                                        'group relative flex aspect-[16/10] flex-col overflow-hidden rounded-md border border-line bg-bg',
                                        isLive && 'transition hover:border-line-strong',
                                    )}
                                >
                                    <div className="flex h-7 shrink-0 items-center gap-1.5 border-b border-line px-3">
                                        <span className="h-2 w-2 rounded-full bg-white/10" />
                                        <span className="h-2 w-2 rounded-full bg-white/10" />
                                        <span className="h-2 w-2 rounded-full bg-white/10" />
                                        <span className="ml-2 truncate font-mono text-2xs text-neutral-600">{stripProtocol(url)}</span>
                                    </div>
                                    <div
                                        className="flex flex-1 items-center justify-center"
                                        style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)', backgroundSize: '14px 14px' }}
                                    >
                                        {!deployment ? (
                                            <Skeleton className="h-4 w-32" />
                                        ) : isBuilding ? (
                                            <span className="text-13 text-neutral-500">Building…</span>
                                        ) : isFailed ? (
                                            <span className="text-13 text-red-400/80">Build failed</span>
                                        ) : deployment.status === 'stopped' ? (
                                            <span className="text-13 text-neutral-500">Stopped</span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-bg-raised px-3 py-1 text-xs text-neutral-300 transition group-hover:text-white">
                                                Open site <Icon.External size={12} />
                                            </span>
                                        )}
                                    </div>
                                </a>

                                {/* Facts */}
                                {!deployment ? (
                                    <div className="space-y-5">
                                        {[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-9 w-full max-w-sm" />)}
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 content-start gap-x-8 gap-y-6 sm:grid-cols-2">
                                        <div className="sm:col-span-2">
                                            <Field label="Domains">
                                                <div className="space-y-1">
                                                    <div className="flex items-center gap-1">
                                                        <a href={url} target="_blank" rel="noopener noreferrer" className="truncate font-medium hover:underline hover:underline-offset-2">
                                                            {stripProtocol(url)}
                                                        </a>
                                                        <CopyButton value={url} />
                                                    </div>
                                                    {deployment.custom_domain && (
                                                        <div className="flex items-center gap-1">
                                                            <a href={`https://${deployment.custom_domain}`} target="_blank" rel="noopener noreferrer" className="truncate font-medium hover:underline hover:underline-offset-2">
                                                                {deployment.custom_domain}
                                                            </a>
                                                            <CopyButton value={`https://${deployment.custom_domain}`} />
                                                        </div>
                                                    )}
                                                </div>
                                            </Field>
                                        </div>
                                        <Field label="Status">
                                            <StatusBadge status={deployment.status} />
                                        </Field>
                                        <Field label="Created">
                                            <span title={fullDate(deployment.created_at)}>
                                                {relativeTime(deployment.created_at)}
                                            </span>
                                        </Field>
                                        <Field label="Source">
                                            <div className="space-y-1 text-13">
                                                {deployment.repository_name && (
                                                    <div className="flex items-center gap-1.5 text-neutral-200">
                                                        <Icon.Github size={13} className="text-neutral-500" />
                                                        <span className="truncate">{deployment.repository_name}</span>
                                                    </div>
                                                )}
                                                <div className="flex items-center gap-1.5 text-neutral-200">
                                                    <Icon.Branch size={13} className="text-neutral-500" />
                                                    <span className="truncate font-mono text-xs">{deployment.branch || 'main'}</span>
                                                </div>
                                                {currentBuild?.commit_hash && (
                                                    <div className="flex items-center gap-1.5 text-neutral-400">
                                                        <Icon.Commit size={13} className="text-neutral-500" />
                                                        <span className="font-mono text-xs">{currentBuild.commit_hash.slice(0, 7)}</span>
                                                    </div>
                                                )}
                                            </div>
                                        </Field>
                                        <Field label="Git Integration">
                                            {deployment.github_webhook_id ? (
                                                <span className="inline-flex items-center gap-1.5 text-13 text-neutral-200" title={`Pushes to ${deployment.branch} redeploy automatically`}>
                                                    <Icon.Webhook size={13} className="text-emerald-400" /> Auto-deploy on push
                                                </span>
                                            ) : (
                                                <span className="inline-flex items-center gap-1.5 text-13 text-neutral-500" title="Webhook registration failed or hasn't run — use Redeploy instead">
                                                    <Icon.Webhook size={13} /> Not connected
                                                </span>
                                            )}
                                        </Field>
                                    </div>
                                )}
                            </div>
                        </section>

                        {isFailed && (
                            <div className="flex flex-col gap-3 rounded-lg border border-red-500/25 bg-red-500/[0.05] p-4 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <div className="text-sm font-medium text-red-200">The latest build failed</div>
                                    <div className="text-13 text-red-200/70">Open the build logs to see what went wrong.</div>
                                </div>
                                <Button onClick={() => setTab('Logs')}>View Logs</Button>
                            </div>
                        )}

                        {builds.length > 0 && (
                            <section className="overflow-hidden rounded-lg border border-line bg-bg-raised">
                                <div className="flex items-center justify-between border-b border-line px-5 py-3.5 sm:px-6">
                                    <h2 className="text-sm font-semibold text-neutral-100">Recent Deployments</h2>
                                    <Button size="xs" variant="ghost" onClick={() => setTab('Deployments')}>
                                        View all <Icon.ChevronRight size={13} />
                                    </Button>
                                </div>
                                <BuildList builds={builds.slice(0, 3)} />
                            </section>
                        )}
                    </>
                )}

                {/* ---------------- Deployments ---------------- */}
                {tab === 'Deployments' && (
                    builds.length === 0 ? (
                        <EmptyState icon={<Icon.Rollback size={18} />} title="No deployment history yet" description="Each redeploy or push creates an entry here that you can roll back to." />
                    ) : (
                        <section className="overflow-hidden rounded-lg border border-line bg-bg-raised">
                            <BuildList builds={builds} onRollback={handleRollback} busy={redeploying} />
                        </section>
                    )
                )}

                {/* ---------------- Logs ---------------- */}
                {tab === 'Logs' && (
                    <LogViewer logs={logs} live={isBuilding} title={`${projectName} — build & runtime`} height="h-[calc(100vh-340px)] min-h-[360px]" />
                )}

                {/* ---------------- Settings ---------------- */}
                {tab === 'Settings' && deployment && (
                    <div className="space-y-6">
                        <Section
                            title="Environment Variables"
                            description="Variables are injected into the container at build and run time. Changes apply on the next redeploy."
                            footer={
                                <>
                                    <InlineMessage message={envSaveMessage?.text} tone={envSaveMessage?.tone} />
                                    <Button variant="primary" className="ml-auto" onClick={handleSaveEnvVars} loading={savingEnvVars}>Save</Button>
                                </>
                            }
                        >
                            <EnvVarEditor rows={envVarRows} onChange={setEnvVarRows} />
                        </Section>

                        <Section
                            title="Domains"
                            description={deployment.custom_domain
                                ? 'Your project is reachable on these domains.'
                                : <>Add a DNS <span className="font-mono text-xs text-neutral-300">A</span> record pointing your domain at this server first, then connect it here.</>}
                            footer={(!deployment.custom_domain || domainMessage) && (
                                <>
                                    <InlineMessage message={domainMessage?.text} tone={domainMessage?.tone} />
                                    {!deployment.custom_domain && (
                                        <Button variant="primary" className="ml-auto" onClick={handleConnectDomain} loading={domainBusy} disabled={!domainInput.trim()}>
                                            Add Domain
                                        </Button>
                                    )}
                                </>
                            )}
                        >
                            <div className="divide-y divide-line overflow-hidden rounded-md border border-line">
                                <div className="flex items-center justify-between gap-3 bg-bg px-4 py-3">
                                    <div className="flex min-w-0 items-center gap-2.5">
                                        <StatusDot status={deployment.status} />
                                        <span className="truncate text-sm font-medium text-neutral-100">{stripProtocol(url)}</span>
                                    </div>
                                    <Tag>Default</Tag>
                                </div>
                                {deployment.custom_domain ? (
                                    <div className="flex items-center justify-between gap-3 bg-bg px-4 py-3">
                                        <div className="flex min-w-0 items-center gap-2.5">
                                            <Icon.Lock size={13} className="text-neutral-500" />
                                            <a href={`https://${deployment.custom_domain}`} target="_blank" rel="noopener noreferrer" className="truncate text-sm font-medium text-neutral-100 hover:underline hover:underline-offset-2">
                                                {deployment.custom_domain}
                                            </a>
                                        </div>
                                        <Button size="xs" variant="danger-ghost" onClick={handleRemoveDomain} loading={domainBusy}>Remove</Button>
                                    </div>
                                ) : (
                                    <div className="bg-bg p-3">
                                        <input
                                            value={domainInput}
                                            onChange={(e) => setDomainInput(e.target.value)}
                                            onKeyDown={(e) => { if (e.key === 'Enter') handleConnectDomain(); }}
                                            placeholder="example.com"
                                            className="input font-mono text-13"
                                            spellCheck={false}
                                            aria-label="Custom domain"
                                        />
                                    </div>
                                )}
                            </div>
                        </Section>

                        <Section
                            title="Persistent Storage"
                            description="An in-container path backed by a named volume, so files there survive redeploys instead of being wiped with the old container. Leave blank to disable."
                            footer={
                                <>
                                    <InlineMessage message={volumeSaveMessage?.text} tone={volumeSaveMessage?.tone} />
                                    <Button variant="primary" className="ml-auto" onClick={handleSaveVolumePath} loading={savingVolumePath}>Save</Button>
                                </>
                            }
                        >
                            <div className="relative max-w-md">
                                <Icon.Database size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
                                <input
                                    value={volumePathInput}
                                    onChange={(e) => setVolumePathInput(e.target.value)}
                                    placeholder="/app/data"
                                    className="input pl-9 font-mono text-13"
                                    spellCheck={false}
                                    aria-label="Persistent data path"
                                />
                            </div>
                        </Section>

                        <Section
                            tone="danger"
                            title="Delete Project"
                            description="Permanently removes the container, subdomain, custom domain and all deployment history. This cannot be undone."
                            footer={<Button variant="danger" className="ml-auto" onClick={handleDelete} loading={deleting}>Delete</Button>}
                        />
                    </div>
                )}
            </Container>
        </>
    );
}

function BuildList({ builds, onRollback, busy }) {
    const currentId = builds.find(b => b.status === 'success')?.id;
    return (
        <ul className="divide-y divide-line">
            {builds.map((build) => {
                const isCurrent = build.id === currentId;
                return (
                    <li key={build.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 py-3.5 sm:grid-cols-[170px_minmax(0,1fr)_140px_auto] sm:px-6">
                        <div className="flex items-center gap-2">
                            <span className="font-mono text-13 text-neutral-100">{(build.commit_hash || '—').slice(0, 7)}</span>
                            {isCurrent && <Tag tone="blue">Current</Tag>}
                        </div>
                        <div className="hidden items-center gap-3 sm:flex">
                            <StatusBadge status={build.status} />
                            {build.triggered_by && build.triggered_by !== 'manual' && <Tag>{build.triggered_by}</Tag>}
                        </div>
                        <div className="hidden text-13 text-neutral-500 sm:block" title={fullDate(build.created_at)}>
                            {relativeTime(build.created_at)}
                        </div>
                        <div className="flex justify-end">
                            {onRollback && !isCurrent && build.status === 'success' ? (
                                <Button size="xs" onClick={() => onRollback(build)} disabled={busy}>
                                    <Icon.Rollback size={13} /> Roll back
                                </Button>
                            ) : (
                                <span className="text-13 text-neutral-500 sm:hidden">{relativeTime(build.created_at)}</span>
                            )}
                        </div>
                    </li>
                );
            })}
        </ul>
    );
}

export default DeploymentDetail;
