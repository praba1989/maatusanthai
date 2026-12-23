import '@fontsource/mukta-malar/400.css';
import '@fontsource/mukta-malar/600.css';
import './styles.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';

import { AuthProvider } from './auth';
import { I18nProvider } from './i18n';
import { routes } from './routes';
import { applyThemeVariables } from './themeVars';

applyThemeVariables();

const router = createBrowserRouter(routes);

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Missing #root element');

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  </StrictMode>,
);
