import { useEffect, useState } from 'react';
import { githubLoginUrl, githubLogoutUrl, logout, deleteAllMyData, getMe } from './api';
import { Button, Container, Icon, InlineMessage, PageHeader, Section, useConfirm } from './components/ui';

export default function Settings() {
  const confirm = useConfirm();
  const [me, setMe] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    getMe().then(setMe).catch(() => {});
  }, []);

  const handleLogoutAll = async () => {
    const ok = await confirm({
      title: 'Log out of all devices?',
      description: 'Every active session, including this one, will be signed out.',
      confirmLabel: 'Log Out',
    });
    if (!ok) return;
    await logout();
    window.location.href = githubLogoutUrl();
  };

  const handleDeleteAllData = async () => {
    const ok = await confirm({
      title: 'Delete all data',
      description: 'This stops every running service and permanently deletes all of your projects, domains and deployment history. This cannot be undone.',
      confirmText: me?.username || 'delete my data',
      confirmLabel: 'Delete Everything',
      tone: 'danger',
    });
    if (!ok) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteAllMyData();
      window.location.href = githubLogoutUrl();
    } catch (e) {
      setDeleteError(e.message || 'Failed to delete data. Please try again.');
      setDeleting(false);
    }
  };

  return (
    <>
      <PageHeader title="Settings" description="Manage your account and connected services." />
      <Container className="pt-8">
        <div className="mx-auto max-w-3xl space-y-6">
          <Section
            title="Login Connection"
            description="Your account signs in with GitHub. Re-authorize if repositories stop loading or you changed organization access."
            footer={
              <>
                <span className="hint">Read access is used only to clone repositories during builds.</span>
                <Button className="ml-auto" onClick={() => { window.location.href = githubLoginUrl(true); }}>
                  Re-authorize
                </Button>
              </>
            }
          >
            <div className="flex items-center justify-between gap-3 rounded-md border border-line bg-bg px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-black">
                  <Icon.Github size={16} />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-neutral-100">{me?.username || 'GitHub'}</div>
                  <div className="text-13 text-neutral-500">Connected</div>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 text-13 text-emerald-400">
                <Icon.Check size={14} strokeWidth={2} /> Active
              </span>
            </div>
          </Section>

          <Section
            title="Sessions"
            description="Sign out everywhere you're currently logged in, including other browsers and devices."
            footer={<Button className="ml-auto" onClick={handleLogoutAll}><Icon.Logout size={14} /> Log out of all devices</Button>}
          />

          <Section
            tone="danger"
            title="Delete All Data"
            description="Permanently stops every running service and deletes all of your projects, domains and deployment history. This action is not reversible — please continue with caution."
            footer={
              <>
                <InlineMessage message={deleteError} tone="red" />
                <Button variant="danger" className="ml-auto" onClick={handleDeleteAllData} loading={deleting}>Delete All Data</Button>
              </>
            }
          />
        </div>
      </Container>
    </>
  );
}
