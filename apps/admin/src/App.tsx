import { languages } from '@maatusanthai/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router';

import { api, useAuth } from './auth';
import { Loading } from './components';
import { useI18n } from './i18n';
import { Icon, type IconName } from './icons';
import { unwrap } from './query';

function LanguageToggle() {
  const { t, language, setLanguage } = useI18n();
  return (
    <div role="group" aria-label="Language" className="languages">
      {languages.map((lang) => (
        <button key={lang} type="button" aria-pressed={lang === language} onClick={() => setLanguage(lang)}>
          {t.language[lang]}
        </button>
      ))}
    </div>
  );
}

/** Restores the session on first load, then shows the login page or the panel. */
export function Root() {
  const { ready, restore } = useAuth();
  useEffect(() => {
    void restore();
  }, [restore]);
  return ready ? <Outlet /> : <Loading />;
}

interface MenuLink {
  to: string;
  label: string;
  icon: IconName;
  /** How many things wait there. */
  count?: number | undefined;
  superAdmin?: boolean;
}

export function Layout() {
  const { t } = useI18n();
  const { staff, logout } = useAuth();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const totals = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => unwrap(api.GET('/admin/dashboard')),
    refetchInterval: 60_000,
    enabled: staff !== null,
  });
  if (!staff) return <Navigate to="/login" replace />;
  const superAdmin = staff.role === 'super_admin';
  const nav = t.admin.nav;
  const groups: { label: string; links: MenuLink[] }[] = [
    {
      label: t.admin.navGroups.daily,
      links: [
        { to: '/', label: nav.queue, icon: 'queue', count: totals.data && totals.data.pending_posts + totals.data.pending_edits },
        { to: '/dashboard', label: nav.dashboard, icon: 'dashboard' },
        { to: '/listings', label: nav.listings, icon: 'listings' },
        { to: '/users', label: nav.users, icon: 'users' },
        { to: '/reports', label: nav.reports, icon: 'reports', count: totals.data?.open_reports },
      ],
    },
    {
      label: t.admin.navGroups.setup,
      links: [
        { to: '/master-data', label: nav.masterData, icon: 'masterData' },
        { to: '/locations', label: nav.locations, icon: 'locations' },
        { to: '/plans', label: nav.plans, icon: 'plans', superAdmin: true },
        { to: '/settings', label: nav.settings, icon: 'settings', superAdmin: true },
      ],
    },
    {
      label: t.admin.navGroups.team,
      links: [
        { to: '/staff', label: nav.staff, icon: 'staff', superAdmin: true },
        { to: '/audit-log', label: nav.auditLog, icon: 'auditLog', superAdmin: true },
        { to: '/status', label: t.admin.serviceStatus, icon: 'status' },
      ],
    },
  ];
  const here = groups.flatMap((g) => g.links).find((link) => link.to === pathname);
  return (
    <div className="shell">
      <aside className={menuOpen ? 'sidebar open' : 'sidebar'}>
        <div className="brand">
          <img className="logo" src="/logo.webp" width="480" height="236" alt={t.appName} />
        </div>
        <nav className="sidenav" aria-label={t.admin.common.menu}>
          {groups.map((group) => (
            <div key={group.label}>
              <p>{group.label}</p>
              {group.links
                .filter((link) => superAdmin || !link.superAdmin)
                .map((link) => (
                  <NavLink key={link.to} to={link.to} end onClick={() => setMenuOpen(false)}>
                    <Icon name={link.icon} />
                    {link.label}
                    {!!link.count && <span className="count">{link.count}</span>}
                  </NavLink>
                ))}
            </div>
          ))}
        </nav>
      </aside>
      {menuOpen && <button type="button" className="scrim" aria-label={t.admin.common.close} onClick={() => setMenuOpen(false)} />}
      <div className="page">
        <header className="topbar">
          <button type="button" className="icon-button menu-button" aria-label={t.admin.common.menu} aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}>
            <Icon name="menu" />
          </button>
          <h1>{here?.label ?? t.admin.title}</h1>
          <LanguageToggle />
          <div className="who">
            <span className="avatar" aria-hidden="true">
              {[...staff.name][0]}
            </span>
            <span>
              <strong>{staff.name}</strong>
              <small>{superAdmin ? t.admin.staff.superAdmin : t.admin.staff.moderator}</small>
            </span>
          </div>
          <button type="button" className="logout" aria-label={nav.logout} onClick={() => void logout()}>
            <Icon name="logout" />
            <span>{nav.logout}</span>
          </button>
        </header>
        <main>
          <Outlet />
        </main>
      </div>
    </div>
  );
}

/** Hides super-admin pages from moderators. The API checks the role as well. */
export function SuperAdminOnly({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const { staff } = useAuth();
  if (staff?.role !== 'super_admin') return <p className="notice">{t.admin.common.forbidden}</p>;
  return <>{children}</>;
}
