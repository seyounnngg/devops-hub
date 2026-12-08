import { useState, useEffect, useRef } from 'react';
import { BrowserRouter, Routes, Route } from "react-router-dom";

import Layout, { LogoMark } from "./components/Layout";
import { Button, ConfirmProvider, Icon, Spinner } from "./components/ui";
import Dashboard from "./Dashboard";
import CreateProject from "./CreateProject";
import Progress from "./Progress";
import DeploymentDetail from "./DeploymentDetail";
import Activity from "./Activity";
import Settings from "./Settings";
import { setSessionInvalidatedHandler, getMe, logout, githubLoginUrl, githubLogoutUrl } from "./api";

// Login-first landing (per-user isolation: nothing is visible until signed in)
function LoginLanding() {
    const [redirecting, setRedirecting] = useState(false);

    return (
        <div className="relative flex min-h-screen flex-col bg-bg text-neutral-200">
            {/* Subtle grid + glow backdrop */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-[0.35]"
                style={{
                    backgroundImage:
                        'linear-gradient(to right, rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.05) 1px, transparent 1px)',
                    backgroundSize: '56px 56px',
                    maskImage: 'radial-gradient(ellipse 60% 50% at 50% 40%, black 30%, transparent 75%)',
                    WebkitMaskImage: 'radial-gradient(ellipse 60% 50% at 50% 40%, black 30%, transparent 75%)',
                }}
            />
            <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-[30%] h-[320px] w-[620px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-blue-500/10 blur-[110px]" />

            <header className="relative z-10 mx-auto flex h-16 w-full max-w-6xl items-center px-6">
                <div className="flex items-center gap-2.5">
                    <LogoMark />
                    <span className="text-sm font-semibold tracking-tight text-white">DevOps Hub</span>
                </div>
            </header>

            <main className="relative z-10 flex flex-1 items-center justify-center px-6 pb-24">
                <div className="w-full max-w-[400px]">
                    <div className="mb-8 text-center">
                        <h1 className="text-[32px] font-semibold leading-[1.1] tracking-[-0.035em] text-white">
                            Log in to DevOps Hub
                        </h1>
                        <p className="mt-3 text-[15px] leading-relaxed text-neutral-400">
                            Push to GitHub, get a live URL on <span className="font-mono text-[13px] text-neutral-200">*.hgu.app</span>.
                        </p>
                    </div>

                    <Button
                        variant="primary"
                        size="lg"
                        loading={redirecting}
                        onClick={() => { setRedirecting(true); window.location.href = githubLoginUrl(); }}
                        className="h-11 w-full justify-center text-[15px]"
                    >
                        {!redirecting && <Icon.Github size={18} />}
                        Continue with GitHub
                    </Button>

                    <ul className="mt-8 space-y-2.5 border-t border-line pt-6 text-13 text-neutral-400">
                        {[
                            'Automatic HTTPS on your own subdomain',
                            'Redeploy on every push, roll back in one click',
                            'Isolated per account — only you see your projects',
                        ].map((t) => (
                            <li key={t} className="flex items-start gap-2.5">
                                <Icon.Check size={15} className="mt-0.5 text-neutral-500" />
                                {t}
                            </li>
                        ))}
                    </ul>

                    <p className="mt-8 text-center text-2xs leading-relaxed text-neutral-600">
                        We request repository read access only to clone your code during builds.
                    </p>
                </div>
            </main>

            <footer className="relative z-10 border-t border-line">
                <div className="mx-auto flex h-12 max-w-6xl items-center justify-between px-6 text-2xs text-neutral-600">
                    <span>Handong Global University</span>
                    <span>Team 8 · Software Engineering</span>
                </div>
            </footer>
        </div>
    );
}

function AppContent() {
    const [user, setUser] = useState(null);
    const [checking, setChecking] = useState(true);
    const [showSessionExpiredModal, setShowSessionExpiredModal] = useState(false);
    // Only a session that was valid and then got revoked shows the "session ended" dialog;
    // the initial /me 401 of a logged-out visitor must just show the login page.
    const wasAuthed = useRef(false);

    useEffect(() => {
        // Session lives in an httpOnly cookie — ask the backend whether we're logged in.
        getMe()
            .then((me) => { wasAuthed.current = true; setUser(me || {}); })
            .catch(() => setUser(null))
            .finally(() => setChecking(false));

        setSessionInvalidatedHandler(() => {
            if (!wasAuthed.current) return;
            wasAuthed.current = false;
            setUser(null);
            setShowSessionExpiredModal(true);
        });
    }, []);

    const handleLogout = async () => {
        await logout();
        setUser(null);
        window.location.href = githubLogoutUrl();
    };

    if (checking) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-bg text-neutral-600">
                <Spinner size={20} />
            </div>
        );
    }

    if (!user && !showSessionExpiredModal) {
        return <LoginLanding />;
    }

    return (
        <BrowserRouter>
            <ConfirmProvider>
                {user ? (
                    <Layout onLogout={handleLogout} user={user}>
                        <Routes>
                            <Route path="/" element={<Dashboard />} />
                            <Route path="/dashboard" element={<Dashboard />} />
                            <Route path="/create" element={<CreateProject />} />
                            <Route path="/progress" element={<Progress />} />
                            <Route path="/detail" element={<DeploymentDetail />} />
                            <Route path="/activity" element={<Activity />} />
                            <Route path="/settings" element={<Settings />} />
                            <Route path="*" element={<Dashboard />} />
                        </Routes>
                    </Layout>
                ) : (
                    <div className="min-h-screen bg-bg" />
                )}
            </ConfirmProvider>

            {/* Session ended from another device */}
            {showSessionExpiredModal && (
                <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]">
                    <div className="w-full max-w-sm animate-fade-in overflow-hidden rounded-xl border border-line-strong bg-bg-raised shadow-2xl">
                        <div className="p-6">
                            <div className="mb-4 flex h-9 w-9 items-center justify-center rounded-lg border border-line-strong bg-bg text-neutral-300">
                                <Icon.Lock size={16} />
                            </div>
                            <h2 className="text-lg font-semibold tracking-tight text-white">Session ended</h2>
                            <p className="mt-2 text-sm leading-relaxed text-neutral-400">
                                You were logged out because your session was ended from another device or browser.
                            </p>
                        </div>
                        <div className="flex justify-end border-t border-line bg-bg px-6 py-3">
                            <Button
                                variant="primary"
                                onClick={() => {
                                    setShowSessionExpiredModal(false);
                                    window.location.href = '/';
                                }}
                            >
                                Log in again
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </BrowserRouter>
    );
}

export default function App() {
    return <AppContent />;
}
