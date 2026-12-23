import type { RouteObject } from 'react-router';

import { Layout, Root, SuperAdminOnly } from './App';
import { AuditLogPage } from './pages/AuditLogPage';
import { DashboardPage } from './pages/DashboardPage';
import { ListingsPage } from './pages/ListingsPage';
import { LocationsPage } from './pages/LocationsPage';
import { LoginPage } from './pages/LoginPage';
import { MasterDataPage } from './pages/MasterDataPage';
import { PlansPage } from './pages/PlansPage';
import { QueuePage } from './pages/QueuePage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { StaffPage } from './pages/StaffPage';
import { StatusPage } from './pages/StatusPage';
import { UsersPage } from './pages/UsersPage';

export const routes: RouteObject[] = [
  {
    element: <Root />,
    children: [
      { path: '/login', element: <LoginPage /> },
      {
        path: '/',
        element: <Layout />,
        children: [
          { index: true, element: <QueuePage /> },
          { path: 'dashboard', element: <DashboardPage /> },
          { path: 'listings', element: <ListingsPage /> },
          { path: 'users', element: <UsersPage /> },
          { path: 'reports', element: <ReportsPage /> },
          { path: 'plans', element: <SuperAdminOnly><PlansPage /></SuperAdminOnly> },
          { path: 'settings', element: <SuperAdminOnly><SettingsPage /></SuperAdminOnly> },
          { path: 'master-data', element: <MasterDataPage /> },
          { path: 'locations', element: <LocationsPage /> },
          { path: 'staff', element: <SuperAdminOnly><StaffPage /></SuperAdminOnly> },
          { path: 'audit-log', element: <SuperAdminOnly><AuditLogPage /></SuperAdminOnly> },
          { path: 'status', element: <StatusPage /> },
        ],
      },
    ],
  },
];
