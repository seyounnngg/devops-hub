import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getDeployments } from './api';
import {
  Button, Container, EmptyState, Icon, PageHeader, Skeleton, StatusBadge, cx, fullDate, isWeb, relativeTime,
} from './components/ui';

const FILTERS = [
  { label: 'All', value: 'all' },
  { label: 'Ready', value: 'ready' },
  { label: 'Error', value: 'failed' },
  { label: 'Stopped', value: 'stopped' },
];

function dayLabel(date) {
  const d = new Date(date);
  const today = new Date();
  const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

export default function Activity() {
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    (async () => {
      try {
        const data = await getDeployments();
        setActivities((Array.isArray(data) ? data : [])
          .filter(isWeb)
          .sort((a, b) => new Date(b.created_at) - new Date(a.created_at)));
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const groups = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const items = activities
      .filter(a => {
        if (filter === 'failed') return a.status === 'failed';
        if (filter === 'ready') return a.status === 'running' || a.status === 'completed';
        if (filter === 'stopped') return a.status === 'stopped';
        return true;
      })
      .filter(a => !q
        || a.project_name?.toLowerCase().includes(q)
        || a.repository_name?.toLowerCase().includes(q)
        || a.branch?.toLowerCase().includes(q));
    const out = [];
    for (const a of items) {
      const label = dayLabel(a.created_at);
      if (!out.length || out[out.length - 1].label !== label) out.push({ label, items: [] });
      out[out.length - 1].items.push(a);
    }
    return out;
  }, [activities, filter, searchTerm]);

  const open = (a) => {
    localStorage.setItem('currentProject', a.project_name);
    navigate('/detail');
  };

  return (
    <>
      <PageHeader title="Activity" description="Every deployment across your projects, newest first." />
      <Container className="pt-8">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Icon.Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
            <input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by project, repository or branch..."
              className="input h-10 pl-9"
              aria-label="Search activity"
            />
          </div>
          <div className="flex h-10 items-center gap-0.5 rounded-md border border-line-strong bg-bg p-1">
            {FILTERS.map(f => (
              <button
                key={f.value}
                onClick={() => setFilter(f.value)}
                className={cx(
                  'h-full rounded px-3 text-13 transition-colors',
                  filter === f.value ? 'bg-white/[0.08] text-white' : 'text-neutral-400 hover:text-neutral-100',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="overflow-hidden rounded-lg border border-line">
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="flex items-center gap-4 border-b border-line px-5 py-4 last:border-0">
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="ml-auto h-3.5 w-16" />
              </div>
            ))}
          </div>
        ) : groups.length === 0 ? (
          <EmptyState
            icon={<Icon.Terminal size={18} />}
            title={activities.length === 0 ? 'No activity yet' : 'Nothing matches'}
            description={activities.length === 0 ? 'Deployments show up here as soon as you create one.' : 'Try a different search or filter.'}
            action={activities.length === 0
              ? <Button variant="primary" onClick={() => navigate('/create')}>New Project</Button>
              : <Button onClick={() => { setFilter('all'); setSearchTerm(''); }}>Clear filters</Button>}
          />
        ) : (
          <div className="space-y-8">
            {groups.map(g => (
              <div key={g.label}>
                <h3 className="mb-2 px-1 text-13 font-medium text-neutral-500">{g.label}</h3>
                <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-bg-raised">
                  {g.items.map((a) => (
                    <li key={a.id}>
                      <button
                        onClick={() => open(a)}
                        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 py-3.5 text-left transition-colors hover:bg-white/[0.02] sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_110px_90px_16px]"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-neutral-100">{a.project_name}</div>
                          <div className="truncate text-13 text-neutral-500 sm:hidden">{relativeTime(a.created_at)}</div>
                        </div>
                        <div className="hidden min-w-0 items-center gap-3 text-13 text-neutral-400 sm:flex">
                          {a.repository_name && (
                            <span className="flex min-w-0 items-center gap-1.5">
                              <Icon.Github size={13} className="text-neutral-500" />
                              <span className="truncate">{a.repository_name}</span>
                            </span>
                          )}
                          {a.branch && (
                            <span className="flex shrink-0 items-center gap-1 font-mono text-xs text-neutral-500">
                              <Icon.Branch size={12} />{a.branch}
                            </span>
                          )}
                        </div>
                        <StatusBadge status={a.status} className="justify-self-end sm:justify-self-start" />
                        <span className="hidden text-right text-13 text-neutral-500 sm:block" title={fullDate(a.created_at)}>
                          {relativeTime(a.created_at)}
                        </span>
                        <Icon.ChevronRight size={14} className="hidden text-neutral-600 sm:block" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Container>
    </>
  );
}
