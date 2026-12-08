import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getDeployments, stopDeployment, restartDeployment, deleteDeployment } from "./api";
import {
    Button, Container, EmptyState, Icon, Menu, MenuItem, MenuSeparator, Skeleton, StatusBadge,
    cx, deploymentUrl, isWeb, relativeTime, stripProtocol, useConfirm,
} from "./components/ui";

/** Deterministic gradient per project so each card has a recognizable mark. */
function ProjectAvatar({ name, size = 32 }) {
    let h = 0;
    for (const c of name || '') h = (h * 31 + c.charCodeAt(0)) % 360;
    return (
        <div
            className="flex shrink-0 items-center justify-center rounded-full text-xs font-semibold uppercase text-white/90 ring-1 ring-white/10"
            style={{
                width: size,
                height: size,
                background: `linear-gradient(135deg, hsl(${h} 70% 45%), hsl(${(h + 50) % 360} 70% 30%))`,
            }}
        >
            {(name || '?').charAt(0)}
        </div>
    );
}

function openProject(navigate, deployment) {
    localStorage.setItem('currentProject', deployment.project_name);
    navigate('/detail');
}

const FILTERS = [
    { label: 'All', value: 'all' },
    { label: 'Ready', value: 'ready' },
    { label: 'Building', value: 'building' },
    { label: 'Error', value: 'failed' },
    { label: 'Stopped', value: 'stopped' },
];

function matchesFilter(d, filter) {
    if (filter === 'all') return true;
    if (filter === 'ready') return d.status === 'running' || d.status === 'completed';
    if (filter === 'building') return d.status === 'building' || d.status === 'pending';
    return d.status === filter;
}

function Dashboard() {
    const navigate = useNavigate();
    const confirm = useConfirm();
    const [deployments, setDeployments] = useState([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState('all');
    const [busyId, setBusyId] = useState(null);

    function loadDeployments() {
        return getDeployments()
            .then((data) => {
                setDeployments(Array.isArray(data) ? data.filter(isWeb) : []);
                setLoadError('');
            })
            .catch((error) => {
                console.error(error);
                setLoadError(error.message || 'Failed to load projects.');
            })
            .finally(() => setLoading(false));
    }

    useEffect(() => {
        getDeployments()
            .then((data) => setDeployments(Array.isArray(data) ? data.filter(isWeb) : []))
            .catch((error) => setLoadError(error.message || 'Failed to load projects.'))
            .finally(() => setLoading(false));
    }, []);

    // Keep cards fresh while anything is still building.
    useEffect(() => {
        if (!deployments.some(d => d.status === 'building' || d.status === 'pending')) return;
        const t = setInterval(loadDeployments, 5000);
        return () => clearInterval(t);
    }, [deployments]);

    async function runAction(id, fn) {
        setBusyId(id);
        try {
            await fn();
        } catch (e) {
            console.error(e);
            await confirm({ title: 'Action failed', description: e.message || 'Something went wrong.', confirmLabel: 'OK', hideCancel: true });
        } finally {
            setBusyId(null);
            loadDeployments();
        }
    }

    async function handleDelete(d) {
        const ok = await confirm({
            title: `Delete ${d.project_name}?`,
            description: 'The running container, its subdomain and its deployment history will be removed. This cannot be undone.',
            confirmLabel: 'Delete',
            tone: 'danger',
        });
        if (!ok) return;
        runAction(d.id, () => deleteDeployment(d.id));
    }

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return deployments
            .filter(d => matchesFilter(d, filter))
            .filter(d => !q
                || d.project_name?.toLowerCase().includes(q)
                || d.repository_name?.toLowerCase().includes(q));
    }, [deployments, filter, query]);

    const counts = useMemo(() => Object.fromEntries(
        FILTERS.map(f => [f.value, deployments.filter(d => matchesFilter(d, f.value)).length])
    ), [deployments]);

    return (
        <Container className="pt-8">
            {/* Toolbar */}
            <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                    <Icon.Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
                    <input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="Search projects..."
                        className="input h-10 pl-9"
                        aria-label="Search projects"
                    />
                </div>
                <div className="scrollbar-hide flex h-10 items-center gap-0.5 overflow-x-auto rounded-md border border-line-strong bg-bg p-1">
                    {FILTERS.map(f => (
                        <button
                            key={f.value}
                            onClick={() => setFilter(f.value)}
                            className={cx(
                                'flex h-full items-center gap-1.5 whitespace-nowrap rounded px-2.5 text-13 transition-colors',
                                filter === f.value ? 'bg-white/[0.08] text-white' : 'text-neutral-400 hover:text-neutral-100',
                            )}
                        >
                            {f.label}
                            <span className={cx('font-mono text-2xs tabular-nums', filter === f.value ? 'text-neutral-400' : 'text-neutral-600')}>
                                {counts[f.value]}
                            </span>
                        </button>
                    ))}
                </div>
            </div>

            {loadError && (
                <div className="mb-6 flex items-center justify-between gap-3 rounded-lg border border-red-500/25 bg-red-500/[0.06] px-4 py-3 text-13 text-red-200">
                    <span>{loadError}</span>
                    <Button size="xs" variant="ghost" onClick={loadDeployments}>Retry</Button>
                </div>
            )}

            {loading ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {[0, 1, 2].map(i => (
                        <div key={i} className="rounded-lg border border-line bg-bg-raised p-5">
                            <div className="flex items-center gap-3">
                                <Skeleton className="h-8 w-8 rounded-full" />
                                <div className="flex-1 space-y-2">
                                    <Skeleton className="h-3.5 w-32" />
                                    <Skeleton className="h-3 w-44" />
                                </div>
                            </div>
                            <Skeleton className="mt-6 h-6 w-40 rounded-full" />
                            <Skeleton className="mt-4 h-3 w-56" />
                        </div>
                    ))}
                </div>
            ) : deployments.length === 0 ? (
                <EmptyState
                    icon={<Icon.Globe size={18} />}
                    title="Deploy your first project"
                    description="Import a GitHub repository and get a live URL on hgu.app in a couple of minutes."
                    action={
                        <Button variant="primary" size="md" onClick={() => navigate('/create')}>
                            <Icon.Github size={15} />
                            Import Git Repository
                        </Button>
                    }
                />
            ) : filtered.length === 0 ? (
                <EmptyState
                    icon={<Icon.Search size={18} />}
                    title="No matching projects"
                    description="Try a different search term or filter."
                    action={<Button onClick={() => { setQuery(''); setFilter('all'); }}>Clear filters</Button>}
                />
            ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {filtered.map((d) => {
                        const url = d.custom_domain ? `https://${d.custom_domain}` : deploymentUrl(d);
                        const live = d.status === 'running' || d.status === 'completed';
                        const busy = busyId === d.id;
                        return (
                            <div
                                key={d.id}
                                role="link"
                                tabIndex={0}
                                onClick={() => openProject(navigate, d)}
                                onKeyDown={(e) => { if (e.key === 'Enter') openProject(navigate, d); }}
                                className={cx(
                                    'group relative flex cursor-pointer flex-col rounded-lg border border-line bg-bg-raised p-5 transition-[border-color,background-color] duration-150',
                                    'hover:border-line-strong hover:bg-bg-subtle',
                                    busy && 'pointer-events-none opacity-60',
                                )}
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <div className="flex min-w-0 items-center gap-3">
                                        <ProjectAvatar name={d.project_name} />
                                        <div className="min-w-0">
                                            <div className="truncate text-sm font-semibold text-neutral-100">{d.project_name}</div>
                                            {live ? (
                                                <a
                                                    href={url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    onClick={(e) => e.stopPropagation()}
                                                    className="block truncate text-13 text-neutral-400 hover:text-neutral-100 hover:underline hover:underline-offset-2"
                                                >
                                                    {stripProtocol(url)}
                                                </a>
                                            ) : (
                                                <div className="truncate text-13 text-neutral-500">{stripProtocol(url)}</div>
                                            )}
                                        </div>
                                    </div>

                                    <Menu
                                        trigger={({ toggle, open }) => (
                                            <button
                                                type="button"
                                                onClick={toggle}
                                                aria-label="Project actions"
                                                className={cx(
                                                    '-mr-1.5 -mt-1 flex h-8 w-8 items-center justify-center rounded-md text-neutral-500 transition hover:bg-white/[0.06] hover:text-neutral-100',
                                                    open && 'bg-white/[0.06] text-neutral-100',
                                                )}
                                            >
                                                {busy ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-neutral-600 border-t-neutral-200" /> : <Icon.Dots size={16} />}
                                            </button>
                                        )}
                                    >
                                        {live && (
                                            <MenuItem icon={<Icon.External size={14} />} onClick={() => window.open(url, '_blank', 'noopener')}>
                                                Visit
                                            </MenuItem>
                                        )}
                                        <MenuItem icon={<Icon.Terminal size={14} />} onClick={() => openProject(navigate, d)}>
                                            View Logs
                                        </MenuItem>
                                        {d.status === 'running' && (
                                            <MenuItem icon={<Icon.Stop size={14} />} onClick={() => runAction(d.id, () => stopDeployment(d.id))}>
                                                Stop
                                            </MenuItem>
                                        )}
                                        {d.status === 'stopped' && (
                                            <MenuItem icon={<Icon.Play size={14} />} onClick={() => runAction(d.id, () => restartDeployment(d.id))}>
                                                Start
                                            </MenuItem>
                                        )}
                                        <MenuSeparator />
                                        <MenuItem tone="danger" icon={<Icon.Trash size={14} />} onClick={() => handleDelete(d)}>
                                            Delete Project
                                        </MenuItem>
                                    </Menu>
                                </div>

                                {d.repository_name && (
                                    <div className="mt-5">
                                        <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line-strong bg-bg px-2.5 py-1 text-13 font-medium text-neutral-300">
                                            <Icon.Github size={13} />
                                            <span className="truncate">{d.repository_name}</span>
                                        </span>
                                    </div>
                                )}

                                <div className="mt-auto pt-4">
                                    <div className="flex items-center justify-between gap-3">
                                        <div className="flex min-w-0 items-center gap-1.5 text-13 text-neutral-500">
                                            <span className="shrink-0">{relativeTime(d.created_at)}</span>
                                            {d.branch && (
                                                <>
                                                    <span className="text-neutral-700">on</span>
                                                    <Icon.Branch size={13} className="text-neutral-500" />
                                                    <span className="truncate font-mono text-xs text-neutral-400">{d.branch}</span>
                                                </>
                                            )}
                                        </div>
                                        <StatusBadge status={d.status} className="shrink-0 text-xs" />
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </Container>
    );
}

export default Dashboard;
