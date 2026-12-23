import { languages } from '@maatusanthai/shared';
import { useEffect } from 'react';
import { Navigate, NavLink, Outlet } from 'react-router';

import { useAuth } from './auth';
import { Loading } from './components';
import { useI18n } from './i18n';

function LanguageToggle() {
  const { t, language, setLanguage } = useI18n();
  return (
    <div role="group" aria-label="Language">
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

export function Layout() {
  const { t } = useI18n();
  const { staff, logout } = useAuth();
  if (!staff) return <Navigate to="/login" replace />;
  const superAdmin = staff.role === 'super_admin';
  const links: [string, string, boolean][] = [
    ['/', t.admin.nav.queue, true],
    ['/dashboard', t.admin.nav.dashboard, true],
    ['/listings', t.admin.nav.listings, true],
    ['/users', t.admin.nav.users, true],
    ['/reports', t.admin.nav.reports, true],
    ['/master-data', t.admin.nav.masterData, true],
    ['/locations', t.admin.nav.locations, true],
    ['/plans', t.admin.nav.plans, superAdmin],
    ['/settings', t.admin.nav.settings, superAdmin],
    ['/staff', t.admin.nav.staff, superAdmin],
    ['/audit-log', t.admin.nav.auditLog, superAdmin],
    ['/status', t.admin.serviceStatus, true],
  ];
  return (
    <>
      <div className="horn-band" />
      <header className="topbar">
        <img className="logo" src="/logo.webp" width="480" height="236" alt={t.appName} />
        <h1>{t.admin.title}</h1>
        <span>{staff.name}</span>
        <LanguageToggle />
        <button type="button" onClick={() => void logout()}>
          {t.admin.nav.logout}
        </button>
      </header>
      <nav className="sidenav">
        {links
          .filter(([, , show]) => show)
          .map(([to, label]) => (
            <NavLink key={to} to={to} end>
              {label}
            </NavLink>
          ))}
      </nav>
      <main>
        <Outlet />
      </main>
    </>
  );
}

/** Hides super-admin pages from moderators. The API checks the role as well. */
export function SuperAdminOnly({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const { staff } = useAuth();
  if (staff?.role !== 'super_admin') return <p className="notice">{t.admin.common.forbidden}</p>;
  return <>{children}</>;
}
