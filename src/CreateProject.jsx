import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { createProject, getRepositories, githubLoginUrl } from './api';
import { Button, Container, Icon, Skeleton, cx, relativeTime, slugify } from './components/ui';
import EnvVarEditor, { rowsToEnvObject } from './components/EnvVarEditor';

// Mirrors the backend's NAME_RE so obvious mistakes are caught before the request.
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,98}[A-Za-z0-9]$|^[A-Za-z0-9]$/;

function validateName(name) {
    if (!name.trim()) return 'Project name is required.';
    if (!NAME_RE.test(name)) return 'Use letters, numbers, dots, dashes or underscores. Must start and end with a letter or number.';
    return '';
}

function Step({ n, label, active, done }) {
    return (
        <div className="flex items-center gap-2.5">
            <span
                className={cx(
                    'flex h-6 w-6 items-center justify-center rounded-full border text-xs font-medium transition-colors',
                    done ? 'border-transparent bg-white text-black'
                        : active ? 'border-white/40 text-white'
                            : 'border-line-strong text-neutral-500',
                )}
            >
                {done ? <Icon.Check size={13} strokeWidth={2.5} /> : n}
            </span>
            <span className={cx('text-13', active || done ? 'text-neutral-100' : 'text-neutral-500')}>{label}</span>
        </div>
    );
}

function CreateProject() {
    const navigate = useNavigate();

    const [selectedRepo, setSelectedRepo] = useState(null);
    const [projectName, setProjectName] = useState('');
    const [branch, setBranch] = useState('main');
    const [envVarRows, setEnvVarRows] = useState([]);
    const [volumePath, setVolumePath] = useState('');
    const [showAdvanced, setShowAdvanced] = useState(false);

    const [repositories, setRepositories] = useState([]);
    const [reposLoading, setReposLoading] = useState(true);
    const [repoLoadError, setRepoLoadError] = useState(null);
    const [repoQuery, setRepoQuery] = useState('');

    const [nameError, setNameError] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        async function loadRepositories() {
            try {
                const response = await getRepositories();
                if (Array.isArray(response)) {
                    setRepositories(response);
                    setRepoLoadError(null);
                } else {
                    setRepositories([]);
                    setRepoLoadError(response?.details || response?.error || 'Failed to load repository list.');
                }
            } catch (err) {
                console.error("Error loading repositories:", err);
                setRepositories([]);
                setRepoLoadError(err.message || 'Error occurred while calling GitHub API.');
            } finally {
                setReposLoading(false);
            }
        }
        loadRepositories();
    }, []);

    const visibleRepos = useMemo(() => {
        const q = repoQuery.trim().toLowerCase();
        const sorted = [...repositories].sort((a, b) =>
            new Date(b.pushed_at || b.updated_at || 0) - new Date(a.pushed_at || a.updated_at || 0));
        return q ? sorted.filter(r => (r.full_name || r.name).toLowerCase().includes(q)) : sorted;
    }, [repositories, repoQuery]);

    const chooseRepo = (repo) => {
        setSelectedRepo(repo);
        setProjectName(slugify(repo.name));
        setBranch(repo.default_branch || 'main');
        setNameError('');
        window.scrollTo({ top: 0 });
    };

    const handleDeploy = () => {
        if (isSubmitting || !selectedRepo) return;
        const err = validateName(projectName);
        if (err) { setNameError(err); return; }
        setIsSubmitting(true);

        // Progress page polls logs by project name, so save it before navigating.
        localStorage.setItem('currentProject', projectName);
        navigate('/progress');

        const envVars = rowsToEnvObject(envVarRows);
        // Fire the deploy request in the background; Progress shows the outcome via logs.
        createProject({
            name: projectName,
            repository: selectedRepo.name,
            branch: branch.trim() || 'main',
            serviceType: 'web',
            ...(Object.keys(envVars).length > 0 ? { envVars } : {}),
            ...(volumePath.trim() ? { volumePath: volumePath.trim() } : {}),
        }).catch((e) => {
            console.error('Deployment request failed:', e);
        }).finally(() => {
            setIsSubmitting(false);
        });
    };

    return (
        <>
            <div className="border-b border-line">
                <Container className="py-8 sm:py-10">
                    <button
                        onClick={() => (selectedRepo ? setSelectedRepo(null) : navigate('/dashboard'))}
                        className="mb-4 inline-flex items-center gap-1.5 text-13 text-neutral-400 transition hover:text-neutral-100"
                    >
                        <Icon.ArrowLeft size={14} />
                        {selectedRepo ? 'Choose a different repository' : 'Back'}
                    </button>
                    <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-white sm:text-[32px]">
                        {selectedRepo ? 'Configure Project' : "Let's build something new."}
                    </h1>
                    <p className="mt-1.5 text-sm text-neutral-400">
                        {selectedRepo
                            ? 'Review the settings below, then deploy. You can change most of them later.'
                            : 'Import a Git repository to deploy it as a web service on hgu.app.'}
                    </p>
                    <div className="mt-6 flex items-center gap-4">
                        <Step n={1} label="Import" active={!selectedRepo} done={!!selectedRepo} />
                        <div className="h-px w-8 bg-line-strong" />
                        <Step n={2} label="Configure" active={!!selectedRepo} />
                        <div className="h-px w-8 bg-line-strong" />
                        <Step n={3} label="Deploy" />
                    </div>
                </Container>
            </div>

            <Container className="pt-8">
                {!selectedRepo ? (
                    /* ---------- Step 1: Import Git Repository ---------- */
                    <div className="mx-auto max-w-2xl overflow-hidden rounded-lg border border-line bg-bg-raised">
                        <div className="border-b border-line p-5">
                            <h2 className="text-base font-semibold text-neutral-100">Import Git Repository</h2>
                            <div className="mt-4 flex gap-2">
                                <div className="flex h-9 items-center gap-2 rounded-md border border-line-strong bg-bg px-3 text-13 text-neutral-300">
                                    <Icon.Github size={15} />
                                    <span className="hidden sm:inline">GitHub</span>
                                </div>
                                <div className="relative flex-1">
                                    <Icon.Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
                                    <input
                                        autoFocus
                                        value={repoQuery}
                                        onChange={(e) => setRepoQuery(e.target.value)}
                                        placeholder="Search..."
                                        className="input pl-9"
                                        aria-label="Search repositories"
                                    />
                                </div>
                            </div>
                        </div>

                        {repoLoadError ? (
                            <div className="p-6">
                                <div className="rounded-lg border border-red-500/25 bg-red-500/[0.06] p-4">
                                    <div className="text-sm font-medium text-red-200">Couldn't load repositories from GitHub</div>
                                    <div className="mt-1 text-13 text-red-200/70">{repoLoadError}</div>
                                    <div className="mt-4 flex gap-2">
                                        <Button variant="primary" onClick={() => { window.location.href = githubLoginUrl(true); }}>
                                            <Icon.Github size={14} /> Reconnect GitHub
                                        </Button>
                                        <Button onClick={() => window.location.reload()}>Retry</Button>
                                    </div>
                                </div>
                            </div>
                        ) : reposLoading ? (
                            <div className="divide-y divide-line">
                                {[0, 1, 2, 3, 4].map(i => (
                                    <div key={i} className="flex items-center gap-3 px-5 py-4">
                                        <Skeleton className="h-6 w-6 rounded-full" />
                                        <Skeleton className="h-3.5 w-48" />
                                        <Skeleton className="ml-auto h-8 w-16" />
                                    </div>
                                ))}
                            </div>
                        ) : visibleRepos.length === 0 ? (
                            <div className="px-5 py-12 text-center text-13 text-neutral-500">
                                {repoQuery ? `No repositories match “${repoQuery}”.` : 'No repositories found on your GitHub account.'}
                            </div>
                        ) : (
                            <ul className="max-h-[460px] divide-y divide-line overflow-y-auto">
                                {visibleRepos.map((repo) => (
                                    <li key={repo.id} className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-white/[0.02]">
                                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line-strong bg-bg text-neutral-400">
                                            <Icon.Github size={14} />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-2">
                                                <span className="truncate text-sm font-medium text-neutral-100">{repo.name}</span>
                                                {repo.private && <Icon.Lock size={12} className="text-neutral-500" />}
                                                {(repo.pushed_at || repo.updated_at) && (
                                                    <span className="hidden shrink-0 text-13 text-neutral-500 sm:inline">· {relativeTime(repo.pushed_at || repo.updated_at)}</span>
                                                )}
                                            </div>
                                            {repo.language && <div className="text-xs text-neutral-500">{repo.language}</div>}
                                        </div>
                                        <Button variant="primary" size="sm" onClick={() => chooseRepo(repo)}>Import</Button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                ) : (
                    /* ---------- Step 2: Configure ---------- */
                    <div className="mx-auto grid max-w-4xl grid-cols-1 gap-6 lg:grid-cols-[260px_1fr]">
                        {/* Source summary */}
                        <aside className="space-y-5 lg:pt-1">
                            <div>
                                <div className="mb-2 text-2xs font-medium uppercase tracking-wider text-neutral-500">Importing from GitHub</div>
                                <div className="flex items-center gap-2 text-sm font-medium text-neutral-100">
                                    <Icon.Github size={15} />
                                    <span className="truncate">{selectedRepo.full_name || selectedRepo.name}</span>
                                </div>
                                <div className="mt-1.5 flex items-center gap-1.5 text-13 text-neutral-400">
                                    <Icon.Branch size={13} />
                                    <span className="font-mono text-xs">{branch || 'main'}</span>
                                </div>
                            </div>
                            <div className="border-t border-line pt-5">
                                <div className="mb-2 text-2xs font-medium uppercase tracking-wider text-neutral-500">Domain</div>
                                <div className="break-all font-mono text-xs text-neutral-300">
                                    {slugify(projectName || selectedRepo.name)}.hgu.app
                                </div>
                            </div>
                            <div className="border-t border-line pt-5 text-13 leading-relaxed text-neutral-500">
                                Framework is detected automatically (React, Next.js, Node, Python, Java, Go) — or bring your own Dockerfile.
                            </div>
                        </aside>

                        <div className="overflow-hidden rounded-lg border border-line bg-bg-raised">
                            <div className="space-y-6 p-5 sm:p-6">
                                <div>
                                    <label className="label" htmlFor="project-name">Project Name</label>
                                    <input
                                        id="project-name"
                                        value={projectName}
                                        onChange={(e) => { setProjectName(e.target.value); if (nameError) setNameError(''); }}
                                        className={cx('input', nameError && 'input-error')}
                                        placeholder="my-project"
                                        spellCheck={false}
                                    />
                                    {nameError ? (
                                        <p className="mt-1.5 text-13 text-red-400">{nameError}</p>
                                    ) : (
                                        <p className="hint mt-1.5">Used for the container and your <span className="font-mono text-xs">.hgu.app</span> subdomain.</p>
                                    )}
                                </div>

                                <div>
                                    <label className="label" htmlFor="branch">Branch</label>
                                    <div className="relative">
                                        <Icon.Branch size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
                                        <input
                                            id="branch"
                                            value={branch}
                                            onChange={(e) => setBranch(e.target.value)}
                                            className="input pl-9 font-mono text-13"
                                            placeholder="main"
                                            spellCheck={false}
                                        />
                                    </div>
                                    <p className="hint mt-1.5">Pushes to this branch redeploy the project automatically.</p>
                                </div>

                                <div className="rounded-md border border-line">
                                    <button
                                        type="button"
                                        onClick={() => setShowAdvanced(s => !s)}
                                        className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-medium text-neutral-200 transition hover:bg-white/[0.02]"
                                        aria-expanded={showAdvanced}
                                    >
                                        <Icon.ChevronRight size={14} className={cx('text-neutral-500 transition-transform', showAdvanced && 'rotate-90')} />
                                        Environment Variables &amp; Storage
                                        {envVarRows.filter(r => r.key.trim()).length > 0 && (
                                            <span className="ml-auto font-mono text-2xs text-neutral-500">
                                                {envVarRows.filter(r => r.key.trim()).length} set
                                            </span>
                                        )}
                                    </button>
                                    {showAdvanced && (
                                        <div className="space-y-6 border-t border-line px-4 py-4">
                                            <EnvVarEditor rows={envVarRows} onChange={setEnvVarRows} />
                                            <div>
                                                <label className="label" htmlFor="volume">
                                                    Persistent Data Path <span className="font-normal text-neutral-500">(optional)</span>
                                                </label>
                                                <input
                                                    id="volume"
                                                    value={volumePath}
                                                    onChange={(e) => setVolumePath(e.target.value)}
                                                    className="input font-mono text-13"
                                                    placeholder="/app/data"
                                                    spellCheck={false}
                                                />
                                                <p className="hint mt-1.5">
                                                    In-container path backed by a persistent volume, so uploads or a database file survive redeploys.
                                                </p>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                            <div className="border-t border-line bg-bg p-4 sm:px-6">
                                <Button
                                    variant="primary"
                                    size="lg"
                                    className="w-full justify-center"
                                    loading={isSubmitting}
                                    onClick={handleDeploy}
                                >
                                    Deploy
                                </Button>
                            </div>
                        </div>
                    </div>
                )}
            </Container>
        </>
    );
}

export default CreateProject;
