import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../env', () => ({ API_URL: 'http://api.test' }));

import { I18nProvider } from '../i18n';
import { StatusPage } from '../pages/StatusPage';

function renderPage(language: 'ta' | 'en') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider initial={language}>
        <StatusPage />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

function mockHealth(status: number, checks: Record<string, boolean>) {
  const body = {
    status: Object.values(checks).every(Boolean) ? 'healthy' : 'unhealthy',
    checks: Object.fromEntries(Object.entries(checks).map(([k, healthy]) => [k, { healthy, message: '' }])),
  };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('StatusPage', () => {
  it('shows every service as working', async () => {
    mockHealth(200, { check_database: true, check_redis: true, check_storage: true });
    renderPage('en');
    expect(await screen.findByText('Database')).toBeInTheDocument();
    expect(screen.getAllByText('Working')).toHaveLength(3);
  });

  it('shows a down service from a 503 answer, in Tamil', async () => {
    mockHealth(503, { check_database: true, check_redis: false, check_storage: true });
    renderPage('ta');
    expect(await screen.findByText('இயங்கவில்லை')).toBeInTheDocument();
    expect(screen.getAllByText('இயங்குகிறது')).toHaveLength(2);
  });

  it('shows an error with a retry button when the API cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    renderPage('en');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
