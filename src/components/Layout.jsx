import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Button, Icon, Menu, MenuItem, MenuSeparator, cx } from './ui';

const tabs = [
  { label: 'Overview', path: '/dashboard', match: (p) => p === '/' || p === '/dashboard' || p === '/detail' || p === '/progress' },
  { label: 'Activity', path: '/activity', match: (p) => p === '/activity' },
  { label: 'Settings', path: '/settings', match: (p) => p === '/settings' },
];

export function LogoMark({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#fafafa" />
      <path d="M10 9v14M22 9v14M10 16h12" stroke="#0a0a0a" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function Avatar({ username, size = 24 }) {
  if (!username) {
    return <span className="block rounded-full bg-gradient-to-br from-neutral-600 to-neutral-800" style={{ width: size, height: size }} />;
  }
  return (
    <img
      src={`https://github.com/${encodeURIComponent(username)}.png?size=${size * 2}`}
      alt=""
      width={size}
      height={size}
      className="rounded-full bg-neutral-800 ring-1 ring-white/10"
    />
  );
}

export default function Layout({ children, onLogout, user }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  return (
    <div className="min-h-screen bg-bg text-neutral-200">
      <header className="sticky top-0 z-40 border-b border-line bg-bg/80 backdrop-blur-md supports-[backdrop-filter]:bg-bg/70">
        {/* Top row: scope + actions */}
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Link to="/dashboard" className="flex items-center gap-2.5 rounded-md" aria-label="DevOps Hub home">
              <LogoMark />
              <span className="hidden text-sm font-semibold tracking-tight text-white sm:inline">DevOps Hub</span>
            </Link>
            <svg width="16" height="16" viewBox="0 0 24 24" className="shrink-0 text-neutral-700" aria-hidden="true">
              <path d="M16.88 3.55 7.12 20.45" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            <div className="flex min-w-0 items-center gap-2">
              <Avatar username={user?.username} size={20} />
              <span className="truncate text-sm font-medium text-neutral-200">{user?.username || 'Personal'}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="primary" size="sm" onClick={() => navigate('/create')} className="hidden sm:inline-flex">
              <Icon.Plus size={14} strokeWidth={2} />
              New Project
            </Button>
            <Button variant="secondary" size="icon" onClick={() => navigate('/create')} className="sm:hidden" aria-label="New project">
              <Icon.Plus size={15} strokeWidth={2} />
            </Button>
            <Menu
              trigger={({ toggle, open }) => (
                <button
                  type="button"
                  onClick={toggle}
                  aria-expanded={open}
                  className="rounded-full transition hover:opacity-80"
                  aria-label="Account menu"
                >
                  <Avatar username={user?.username} size={30} />
                </button>
              )}
            >
              <div className="px-2.5 pb-2 pt-1.5">
                <div className="text-13 font-medium text-neutral-100">{user?.username || 'Signed in'}</div>
                <div className="text-2xs text-neutral-500">via GitHub</div>
              </div>
              <MenuSeparator />
              <MenuItem onClick={() => navigate('/dashboard')}>Dashboard</MenuItem>
              <MenuItem onClick={() => navigate('/settings')}>Account Settings</MenuItem>
              <MenuSeparator />
              {onLogout && (
                <MenuItem onClick={onLogout} icon={<Icon.Logout size={14} />}>Log Out</MenuItem>
              )}
            </Menu>
          </div>
        </div>

        {/* Tab row */}
        <nav className="scrollbar-hide mx-auto flex max-w-6xl overflow-x-auto px-1 sm:px-3" aria-label="Main">
          {tabs.map((t) => {
            const active = t.match(pathname);
            return (
              <Link
                key={t.path}
                to={t.path}
                className={cx(
                  'relative whitespace-nowrap px-3 pb-3 pt-1.5 text-13 transition-colors',
                  active ? 'text-white' : 'text-neutral-400 hover:text-neutral-100',
                )}
              >
                {t.label}
                {active && <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-white" />}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="pb-24">{children}</main>
    </div>
  );
}
