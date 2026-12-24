import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../env', () => ({ API_URL: 'http://api.test' }));

import { AuthProvider } from '../auth';
import { I18nProvider } from '../i18n';
import { routes } from '../routes';

type Handler = (body: unknown) => [number, unknown];
let handlers: Record<string, Handler>;
let calls: string[];

const moderator = { id: 1, email: 'mod@example.test', name: 'Mod', role: 'moderator', active: true };
const tokens = { access_token: 'a', refresh_token: 'r', expires_in: 900 };
const queueItems = [
  { listing_id: 7, kind: 'new_post', animal_type: 'Cow', district: 'Erode', price_paise: 6500000, thumbnail_url: null, waiting_hours: 30, waiting_too_long: true },
  { listing_id: 8, kind: 'edit', animal_type: 'Buffalo', district: 'Tiruppur', price_paise: null, thumbnail_url: null, waiting_hours: 1, waiting_too_long: false },
];
const detail = (id: number) => ({
  id, status: 'pending', animal_type: 'Cow', breed: null, sex: 'female', age_months: 36, milk_litres_per_day: null,
  price_paise: 6500000, description: '', village: 'V', taluk: 'T', district: 'Erode', latitude: null, longitude: null,
  declaration_version: 'v', submitted_at: null, expires_at: null, media: [], pending_edit: null, history: [],
  seller: { user_id: 3, name: 'Murugan', phone_last4: '3210', account_type: 'farmer', member_since: '2026-12-01',
    posts_total: 2, posts_live: 1, posts_rejected: 0, posts_removed: 0, reports_against: 0, broker_rejected: false }, owner: null,
});
const reasons = [
  { id: 11, code: 'unclear_photos', name_en: 'Photos are not clear', name_ta: 'படங்கள் தெளிவாக இல்லை', active: true, sort_order: 0, parent_id: null },
  { id: 12, code: 'phone_number', name_en: 'Phone number in text', name_ta: 'தொலைபேசி எண்', active: true, sort_order: 1, parent_id: null },
];

function json(status: number, body: unknown): Response {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  sessionStorage.clear();
  calls = [];
  handlers = {
    'POST /admin/auth/login': () => [200, { staff: moderator, tokens }],
    'GET /admin/queue': () => [200, queueItems],
    'GET /admin/master-data/rejection-reasons': () => [200, reasons],
    'GET /admin/listings/7': () => [200, detail(7)],
    'GET /admin/listings/8': () => [200, detail(8)],
    'POST /admin/listings/7/approve': () => [200, { id: 7, status: 'live' }],
    'POST /admin/listings/7/reject': () => [200, { id: 7, status: 'draft' }],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (resource: Request | string, init?: RequestInit) => {
      const input = typeof resource === 'string' ? new Request(resource, init) : resource;
      const url = new URL(input.url);
      const key = `${input.method} ${url.pathname}`;
      calls.push(key);
      const text = await input.text();
      const handler = handlers[key];
      if (!handler) return json(404, { code: 'not_found', message: '', details: null });
      const [status, body] = handler(text ? JSON.parse(text) : null);
      return json(status, body);
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPanel(path = '/login') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={client}>
      <I18nProvider initial="en">
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return router;
}

async function logIn() {
  const user = userEvent.setup();
  renderPanel();
  await user.type(await screen.findByLabelText('Email'), 'mod@example.test');
  await user.type(screen.getByLabelText('Password'), 'long-enough-password');
  await user.click(screen.getByRole('button', { name: 'Log in' }));
  await screen.findByText('Approval queue', { selector: 'a' });
  return user;
}

describe('admin panel', () => {
  it('sends a logged-out visitor to the login page and shows a wrong password', async () => {
    handlers['POST /admin/auth/login'] = () => [401, { code: 'invalid_credentials', message: '', details: null }];
    const user = userEvent.setup();
    const router = renderPanel('/');
    await user.type(await screen.findByLabelText('Email'), 'x@example.test');
    await user.type(screen.getByLabelText('Password'), 'wrong-password-123');
    await user.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Email or password is wrong')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('hides staff and audit pages from a moderator', async () => {
    await logIn();
    expect(screen.queryByText('Staff', { selector: 'a' })).not.toBeInTheDocument();
    expect(screen.queryByText('Audit log', { selector: 'a' })).not.toBeInTheDocument();
  });

  it('lists the queue oldest first, marks slow posts and shows the seller without the full number', async () => {
    await logIn();
    const items = await screen.findAllByRole('button', { name: /New post|Changes/ });
    expect(items[0]).toHaveTextContent('New post');
    expect(items[0]).toHaveClass('late');
    expect(await screen.findByText(/Murugan · \*\*\*\*3210/)).toBeInTheDocument();
  });

  it('approves with the A key, then Enter for yes', async () => {
    const user = await logIn();
    await screen.findByText(/Murugan/);
    await user.keyboard('a');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(calls).not.toContain('POST /admin/listings/7/approve');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(calls).toContain('POST /admin/listings/7/approve'));
  });

  it('rejects with R then a number key for the reason', async () => {
    let sent: unknown = null;
    handlers['POST /admin/listings/7/reject'] = (body) => {
      sent = body;
      return [200, { id: 7, status: 'draft' }];
    };
    const user = await logIn();
    await screen.findByText(/Murugan/);
    await user.keyboard('r');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.keyboard('2');
    await waitFor(() => expect(sent).toEqual({ reason_id: 12, note: '' }));
  });

  it('moves between posts with J and K', async () => {
    const user = await logIn();
    await screen.findByText(/Murugan/);
    await user.keyboard('j');
    await waitFor(() => expect(calls).toContain('GET /admin/listings/8'));
  });

  it('tells the moderator when someone else already decided the post', async () => {
    handlers['POST /admin/listings/7/approve'] = () => [409, { code: 'already_decided', message: '', details: null }];
    const user = await logIn();
    await screen.findByText(/Murugan/);
    await user.click(screen.getByRole('button', { name: 'Approve (A)' }));
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    expect(await screen.findByText('Another moderator has already decided this post.')).toBeInTheDocument();
  });

  it('shows an empty queue message', async () => {
    handlers['GET /admin/queue'] = () => [200, []];
    await logIn();
    expect(await screen.findByText('No posts are waiting. Check again later.')).toBeInTheDocument();
  });

  it('refreshes an expired access token once and retries', async () => {
    let first = true;
    handlers['GET /admin/queue'] = () => {
      if (first) {
        first = false;
        return [401, { code: 'unauthorized', message: '', details: null }];
      }
      return [200, []];
    };
    handlers['POST /admin/auth/refresh'] = () => [200, { ...tokens, access_token: 'a2', refresh_token: 'r2' }];
    await logIn();
    expect(await screen.findByText('No posts are waiting. Check again later.')).toBeInTheDocument();
    expect(calls).toContain('POST /admin/auth/refresh');
    expect(sessionStorage.getItem('ms_admin_refresh')).toBe('r2');
  });

  it('uses the refresh token only once when the page is loaded again', async () => {
    sessionStorage.setItem('ms_admin_refresh', 'r');
    handlers['POST /admin/auth/refresh'] = () => [200, { ...tokens, refresh_token: 'r2' }];
    handlers['GET /admin/auth/me'] = () => [200, moderator];
    const client = new QueryClient();
    render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <I18nProvider>
            <AuthProvider>
              <RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/'] })} />
            </AuthProvider>
          </I18nProvider>
        </QueryClientProvider>
      </StrictMode>,
    );
    await waitFor(() => expect(calls).toContain('GET /admin/queue'));
    expect(calls.filter((c) => c === 'POST /admin/auth/refresh')).toHaveLength(1);
  });

  it('shows the login page when the session has ended', async () => {
    handlers['GET /admin/queue'] = () => [401, { code: 'unauthorized', message: '', details: null }];
    handlers['POST /admin/auth/refresh'] = () => [401, { code: 'unauthorized', message: '', details: null }];
    await logIn();
    await waitFor(() => expect(document.querySelector('input[type=password]')).not.toBeNull());
  });

  it('asks before turning payments on, and only for a super admin', async () => {
    let sent: unknown = null;
    handlers['POST /admin/auth/login'] = () => [200, { staff: { ...moderator, role: 'super_admin' }, tokens }];
    handlers['GET /admin/settings'] = () => [200, { payments_on: false }];
    handlers['PATCH /admin/settings'] = (body) => {
      sent = body;
      return [200, { payments_on: true }];
    };
    const user = await logIn();
    await user.click(screen.getByText('Settings', { selector: 'a' }));
    await user.click(await screen.findByRole('button', { name: 'Turn payments on' }));
    expect(screen.getByText('This changes the app for every user at once. Continue?', { selector: 'p' })).toBeInTheDocument();
    expect(sent).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(sent).toEqual({ payments_on: true }));
  });

  it('lets a moderator return a contact from a wrong-number report', async () => {
    let returned: unknown = null;
    handlers['GET /admin/reports'] = () => [200, { next_cursor: null, items: [
      { id: 5, listing_id: 7, listing_status: 'live', reporter_id: 9, reason: 'wrong_number', note: '', status: 'open', created_at: '2026-12-20T10:00:00Z', unlock_id: 44 },
    ] }];
    handlers['POST /admin/unlocks/44/return'] = (body) => {
      returned = body;
      return [204, null];
    };
    const user = await logIn();
    expect(screen.queryByText('Settings', { selector: 'a' })).not.toBeInTheDocument();
    await user.click(screen.getByText('Reports', { selector: 'a' }));
    await user.click(await screen.findByRole('button', { name: 'Return contact' }));
    expect(returned).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(returned).toEqual({ reason: 'wrong_number' }));
  });

  it('asks before a post is removed', async () => {
    let sent: unknown = null;
    handlers['GET /admin/listings'] = () => [200, { next_cursor: null, items: [{ id: 7, status: 'live', animal_type: 'Cow', district: 'Erode', price_paise: 4500000 }] }];
    handlers['POST /admin/listings/7/remove'] = (body) => {
      sent = body;
      return [204, null];
    };
    const user = await logIn();
    await user.click(screen.getByText('Posts', { selector: 'a' }));
    await user.click(await screen.findByRole('button', { name: 'Remove' }));
    expect(sent).toBeNull();
    await user.type(screen.getByLabelText('Reason (kept in our records)'), 'Copied photo');
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(sent).toEqual({ note: 'Copied photo' }));
  });

  it('shows who a broker posted for, with a warning about the same animal', async () => {
    const post = detail(7);
    handlers['GET /admin/listings/7'] = () => [200, {
      ...post,
      seller: { ...post.seller, account_type: 'broker' },
      owner: { name: 'Kandasamy', phone: '+919812300045', village: 'Bhavani', agreed_at: '2026-12-20', maybe_same_animal: [21, 22] },
    }];
    await logIn();
    expect(await screen.findByText('Kandasamy')).toBeInTheDocument();
    expect(screen.getByText('+919812300045')).toBeInTheDocument();
    expect(screen.getByText(/same animal as post #21, #22/)).toBeInTheDocument();
  });

  it('filters brokers and asks before one is stopped', async () => {
    const row = { id: 4, name: 'Velu', phone_last4: '1234', district: 'Erode', posts: 3, created_at: '2026-12-01T00:00:00Z', deleted: false, broker_rejected: false };
    handlers['GET /admin/users'] = () => [200, { next_cursor: null, items: [{ ...row, account_type: 'broker' }, { ...row, id: 5, name: 'Mani', account_type: 'farmer' }] }];
    handlers['POST /admin/users/4/broker-reject'] = () => [204, null];
    const user = await logIn();
    await user.click(screen.getByText('Users', { selector: 'a' }));
    expect(await screen.findAllByRole('button', { name: 'Stop broker' })).toHaveLength(1);
    await user.selectOptions(screen.getByLabelText('Account type'), 'broker');
    await user.click(await screen.findByRole('button', { name: 'Stop broker' }));
    expect(calls).not.toContain('POST /admin/users/4/broker-reject');
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(calls).toContain('POST /admin/users/4/broker-reject'));
  });
});
