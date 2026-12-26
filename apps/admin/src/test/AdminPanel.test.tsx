import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../env', () => ({ API_URL: 'http://api.test' }));

import { AuthProvider } from '../auth';
import { indiaToday, presetDays } from '../dateRange';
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
    handlers['GET /admin/settings'] = () => [200, { payments_on: false, posts_paid: false, videos_on: true }];
    handlers['PATCH /admin/settings'] = (body) => {
      sent = body;
      return [200, { payments_on: true, posts_paid: false, videos_on: true }];
    };
    const user = await logIn();
    await user.click(screen.getByText('Settings', { selector: 'a' }));
    await user.click(await screen.findByRole('button', { name: 'Turn payments on' }));
    expect(screen.getByText('This changes the app for every user at once. Continue?', { selector: 'p' })).toBeInTheDocument();
    expect(sent).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(sent).toEqual({ payments_on: true, posts_paid: null, videos_on: null }));
    await user.click(screen.getByRole('button', { name: 'Turn videos off' }));
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(sent).toEqual({ payments_on: null, posts_paid: null, videos_on: false }));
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

  it('turns the pages of a table, and starts at page 1 again for a new filter', async () => {
    const row = (id: number) => ({ id, status: 'live', animal_type: `Cow ${id}`, district: 'Erode', price_paise: 4500000, seller_id: 3, seller_name: 'Murugan', seller_language: 'ta', is_private: false, rejection_en: null, rejection_ta: null, updated_at: '2026-12-20T10:00:00Z' });
    let asked = 0;
    handlers['GET /admin/listings'] = () => {
      asked += 1;
      return [200, asked === 1 ? { next_cursor: 30, items: [row(30)] } : { next_cursor: null, items: [row(10)] }];
    };
    const user = await logIn();
    await user.click(screen.getByText('Posts', { selector: 'a' }));
    expect(await screen.findByText('Cow 30')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('Cow 10')).toBeInTheDocument();
    expect(screen.queryByText('Cow 30')).not.toBeInTheDocument();
    expect(screen.getByText('Page 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(screen.getByText('Cow 30')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    await user.selectOptions(screen.getByLabelText('Status'), 'live');
    expect(await screen.findByText('Page 1')).toBeInTheDocument();
  });

  it('searches places of every level, opens one, and corrects its Tamil name', async () => {
    const place = (id: number, name_en: string, name_ta: string) => ({ id, lgd_code: `${id}`, name_en, name_ta, active: true, is_sample: false });
    const [state, district, taluk] = [place(33, 'Tamil Nadu', 'தமிழ்நாடு'), place(573, 'Erode', 'ஈரோடு'), place(5750, 'Bhavani', 'பவனி')];
    let sent: unknown = null;
    handlers['POST /admin/auth/login'] = () => [200, { staff: { ...moderator, role: 'super_admin' }, tokens }];
    handlers['GET /admin/locations'] = () => [200, [state]];
    handlers['GET /admin/locations/search'] = () => [200, [{ level: 'taluk', place: taluk, parents: [state, district] }]];
    handlers['PATCH /admin/locations/taluk/5750'] = (body) => {
      sent = body;
      return [200, taluk];
    };
    const user = await logIn();
    await user.click(screen.getByText('Locations', { selector: 'a' }));
    expect(await screen.findByText('Tamil Nadu')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Search'), 'bhav');
    expect(await screen.findByText('Taluk · Erode, Tamil Nadu')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit name' }));
    const tamil = screen.getByLabelText('Tamil name');
    await user.clear(tamil);
    await user.type(tamil, 'பவானி');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toEqual({ active: null, name_en: 'Bhavani', name_ta: 'பவானி' }));
    await user.click(await screen.findByRole('button', { name: 'Bhavani' }));
    expect(await screen.findByRole('button', { name: '› Bhavani' })).toBeInTheDocument();
    expect(screen.getByLabelText('Search')).toHaveValue('');
  });

  it('shows seller and buyer plans in tabs, and adds a plan to the open tab', async () => {
    const plan = (id: number, audience: string, name_en: string) => ({ product: { id, code: `p${id}`, audience, name_en, name_ta: name_en, price_paise: 9900, quantity: 1, is_free: false, popular: false, play_product_id: `p${id}`, sort_order: id }, active: true, sold: 0 });
    let sent: unknown = null;
    handlers['POST /admin/auth/login'] = () => [200, { staff: { ...moderator, role: 'super_admin' }, tokens }];
    handlers['GET /admin/products'] = () => [200, [plan(1, 'seller', 'Post plan'), plan(2, 'buyer', 'Contact plan')]];
    handlers['GET /admin/orders'] = () => [200, []];
    handlers['POST /admin/products'] = (body) => {
      sent = body;
      return [201, plan(3, 'buyer', 'New')];
    };
    const user = await logIn();
    await user.click(screen.getByText('Plans', { selector: 'a' }));
    expect(await screen.findByText(/Post plan/)).toBeInTheDocument();
    expect(screen.queryByText(/Contact plan/)).not.toBeInTheDocument();
    // Google charges its own price, so a changed price brings a reminder.
    expect(screen.getByText(/change it in Play Console too/)).toBeInTheDocument();
    const reminder = 'Change this price in Play Console first.';
    expect(screen.queryByText(reminder)).not.toBeInTheDocument();
    const field = within(screen.getByRole('table')).getByRole('spinbutton', { name: 'Price (₹)' });
    await user.type(field, '9');
    expect(screen.getByText(reminder)).toBeInTheDocument();
    await user.type(field, '{backspace}');
    expect(screen.queryByText(reminder)).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Buyer plans (contacts)' }));
    expect(screen.getByText(/Contact plan/)).toBeInTheDocument();
    expect(screen.queryByText(/Post plan/)).not.toBeInTheDocument();
    await user.type(screen.getByPlaceholderText('Play product ID'), 'new_buyer');
    await user.type(screen.getByPlaceholderText('Tamil name'), 'New');
    await user.type(screen.getByPlaceholderText('English name'), 'New');
    await user.type(screen.getByPlaceholderText('Price (₹)'), '50');
    await user.type(screen.getByPlaceholderText('Quantity'), '2');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(sent).toMatchObject({ audience: 'buyer', code: 'new_buyer', price_paise: 5000, quantity: 2 }));
  });

  it('filters master data while typing, and shows no edit buttons to a moderator', async () => {
    const item = (id: number, code: string, name_en: string, parent_id: number | null = null) => ({ id, code, name_en, name_ta: `${name_en} (ta)`, active: true, sort_order: id, parent_id });
    handlers['GET /admin/master-data/animal-types'] = () => [200, [item(1, 'cow', 'Cow'), item(2, 'goat', 'Goat')]];
    handlers['GET /admin/master-data/breeds'] = () => [200, [item(5, 'gir', 'Gir', 1), item(6, 'boer', 'Boer', 2)]];
    const user = await logIn();
    await user.click(screen.getByText('Master data', { selector: 'a' }));
    await user.click(await screen.findByRole('tab', { name: 'Breeds' }));
    expect(await screen.findByText('Gir')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Search'), 'goat');
    expect(screen.getByText('Boer')).toBeInTheDocument();
    expect(screen.queryByText('Gir')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit name' })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Search'), 'xyz');
    expect(screen.getByText(/Nothing found/)).toBeInTheDocument();
  });

  it('starts in English and remembers Tamil when it is chosen', async () => {
    const show = () => render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider>
          <AuthProvider>
            <RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/login'] })} />
          </AuthProvider>
        </I18nProvider>
      </QueryClientProvider>,
    );
    localStorage.clear();
    show();
    expect(await screen.findByText('Staff login')).toBeInTheDocument();
    cleanup();
    localStorage.setItem('ms_admin_language', 'ta');
    show();
    expect(await screen.findByLabelText('கடவுச்சொல்')).toBeInTheDocument();
    localStorage.clear();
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
    const row = { id: 4, name: 'Velu', phone_last4: '1234', district: 'Erode', posts: 3, posts_left: 3, contacts_left: 5, created_at: '2026-12-01T00:00:00Z', deleted: false, broker_rejected: false };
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

  it('shows posts, plan and credits of a user to a super admin, and asks before changing them', async () => {
    const row = { id: 4, name: 'Velu', phone_last4: '1234', account_type: 'farmer', district: 'Erode', posts: 3, posts_left: 3, contacts_left: 5, created_at: '2026-12-01T00:00:00Z', deleted: false, broker_rejected: false };
    const sent: unknown[] = [];
    let left = 5;
    const answer = () => ({
      name: 'Velu', payments_on: true, posts_left: 3, contacts_left: left,
      plans: [{ order_id: 1, name_en: 'Silver', name_ta: 'சில்வர்', audience: 'buyer', quantity: 12, amount_paise: 19900, status: 'paid', is_test: false, created_at: '2026-12-20T10:00:00Z' }],
      changes: [{ id: 1, kind: 'contact', delta: 5, balance_after: 5, reason: 'free_grant', created_at: '2026-12-20T10:00:00Z' }],
      opened: [{ unlock_id: 9, seller_id: 6, seller_name: 'Mani', paid: false, created_at: '2026-12-20T10:00:00Z' }],
    });
    handlers['POST /admin/auth/login'] = () => [200, { staff: { ...moderator, role: 'super_admin' }, tokens }];
    handlers['GET /admin/users'] = () => [200, { next_cursor: null, items: [row] }];
    handlers['GET /admin/users/4/credits'] = () => [200, answer()];
    handlers['GET /admin/listings'] = () => [200, { next_cursor: null, items: [{ id: 77, status: 'live', animal_type: 'Buffalo', district: 'Erode', price_paise: 7500000, seller_id: 4, seller_name: 'Velu', seller_language: 'ta', is_private: false, rejection_en: null, rejection_ta: null, created_at: '2026-12-20T10:00:00Z', updated_at: '2026-12-20T10:00:00Z' }] }];
    handlers['POST /admin/users/4/credits'] = (body) => {
      sent.push(body);
      left = 0;
      return [200, answer()];
    };
    handlers['POST /admin/unlocks/9/return'] = (body) => {
      sent.push(body);
      return [204, null];
    };
    const user = await logIn();
    await user.click(screen.getByText('Users', { selector: 'a' }));
    expect(await screen.findByText('5 / 3')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Details' }));
    expect(await screen.findByText('Silver')).toBeInTheDocument();
    expect(await screen.findByText('Buffalo')).toBeInTheDocument();
    expect(screen.getByText('Opened while free')).toBeInTheDocument();
    const box = screen.getByLabelText('How many contacts are left');
    await user.clear(box);
    await user.type(box, '0');
    await user.click(screen.getByRole('button', { name: 'Change contacts from 5 to 0' }));
    expect(sent).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(sent).toEqual([{ kind: 'contact', balance: 0 }]));
    await user.click(await screen.findByRole('button', { name: 'Close this seller' }));
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(sent).toContainEqual({ reason: 'admin' }));
  });

  it('shows the full number to a super admin only, and asks the API only on a click', async () => {
    const row = { id: 4, name: 'Velu', phone_last4: '1234', account_type: 'farmer', district: 'Erode', posts: 3, posts_left: 3, contacts_left: 5, created_at: '2026-12-01T00:00:00Z', deleted: false, broker_rejected: false };
    handlers['GET /admin/users'] = () => [200, { next_cursor: null, items: [row] }];
    handlers['GET /admin/users/4/contact'] = () => [200, { name: 'Velu', phone: '+919812301234', alternate_phone: '', village: 'Perundurai', taluk: null, district: 'Erode' }];
    const user = await logIn();
    await user.click(screen.getByText('Users', { selector: 'a' }));
    await screen.findByText('Velu');
    expect(screen.queryByRole('button', { name: 'Contact' })).not.toBeInTheDocument();
    // A moderator can open the details, but not the plans and credits.
    handlers['GET /admin/listings'] = () => [200, { next_cursor: null, items: [] }];
    await user.click(screen.getByRole('button', { name: 'Details' }));
    expect(await screen.findByText('No posts yet.')).toBeInTheDocument();
    expect(calls).not.toContain('GET /admin/users/4/credits');
    cleanup();

    handlers['POST /admin/auth/login'] = () => [200, { staff: { ...moderator, role: 'super_admin' }, tokens }];
    sessionStorage.clear();
    const boss = await logIn();
    await boss.click(screen.getByText('Users', { selector: 'a' }));
    await screen.findByText('Velu');
    expect(calls).not.toContain('GET /admin/users/4/contact');
    await boss.click(screen.getByRole('button', { name: 'Contact' }));
    expect(await screen.findByText('+919812301234')).toBeInTheDocument();
    await boss.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('+919812301234')).not.toBeInTheDocument();
  });

  it('says why a post is a draft, and sends the seller a message once', async () => {
    const row = { id: 7, status: 'draft', animal_type: 'Cow', district: 'Erode', price_paise: 4500000, seller_id: 3, seller_name: 'Murugan', seller_language: 'ta', is_private: false, rejection_en: 'Photos are not clear', rejection_ta: 'படங்கள்', updated_at: '2026-12-20T10:00:00Z' };
    handlers['GET /admin/listings'] = () => [200, { next_cursor: null, items: [row, { ...row, id: 8, rejection_en: null }, { ...row, id: 9, rejection_en: null, is_private: true }] }];
    const sent: { text: string; listing_id: number; request_id: string }[] = [];
    handlers['POST /admin/users/3/message'] = (body) => {
      sent.push(body as (typeof sent)[number]);
      return sent.length === 1 ? [400, { code: 'phone_number_in_text', message: '', details: null }] : [204, null];
    };
    const user = await logIn();
    await user.click(screen.getByText('Posts', { selector: 'a' }));
    expect(await screen.findByText('Rejected', { selector: '.chip' })).toBeInTheDocument();
    expect(screen.getByText('Photos are not clear')).toBeInTheDocument();
    expect(screen.getByText('Not finished', { selector: '.chip' })).toBeInTheDocument();
    expect(screen.getByText('Private', { selector: '.chip' })).toBeInTheDocument();

    const [message] = screen.getAllByRole('button', { name: 'Message' });
    if (!message) throw new Error('no message button');
    await user.click(message);
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    await user.type(screen.getByLabelText('Your message'), 'Please add a photo');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Remove the phone number from the message.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Message sent to Murugan.')).toBeInTheDocument();
    expect(sent[1]).toMatchObject({ text: 'Please add a photo', listing_id: 7 });
    expect(sent[1]?.request_id).toBe(sent[0]?.request_id);
  });

  it('sends the chosen dates of the dashboard, and opens a list with the same dates', async () => {
    handlers['GET /admin/metrics'] = () => [200, { new_users: 41, posts_sent: 2, posts_approved: 3, posts_rejected: 4, posts_sold: 5, contacts: 6, enquiries: 7, reports: 8, income_paise: null }];
    handlers['GET /admin/users'] = () => [200, { next_cursor: null, items: [] }];
    const asked = (path: string) =>
      vi.mocked(fetch).mock.calls.map(([input]) => new URL(input instanceof Request ? input.url : String(input))).filter((url) => url.pathname === path).at(-1)?.searchParams;
    const user = await logIn();
    await user.click(screen.getByText('Dashboard', { selector: 'a' }));
    expect(await screen.findByText('41')).toBeInTheDocument();
    expect(screen.queryByText('Income from plans')).not.toBeInTheDocument();
    const names = [...screen.getByLabelText<HTMLSelectElement>('Dates').options].map((o) => o.text);
    expect(names).toEqual(['All', 'Last 7 Days', 'Last 15 Days', 'Last 30 Days', 'Last 6 Months', 'Last 1 Year', 'Custom']);
    expect(asked('/admin/metrics')?.toString()).toBe('');
    await user.selectOptions(screen.getByLabelText('Dates'), '7d');
    await waitFor(() => expect(asked('/admin/metrics')?.get('end')).toBe(indiaToday()));

    await user.selectOptions(screen.getByLabelText('Dates'), 'custom');
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-01-05' } });
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-01-09' } });
    await waitFor(() => expect(asked('/admin/metrics')?.toString()).toBe('start=2026-01-05&end=2026-01-09'));
    await user.click(await screen.findByText('Users joined'));
    await waitFor(() => expect(asked('/admin/users')?.get('start')).toBe('2026-01-05'));
    expect(screen.getByLabelText('End date')).toHaveValue('2026-01-09');
  });
});

describe('date ranges', () => {
  it('counts today as the last day', () => {
    expect(presetDays('7d', '2026-12-24')).toEqual({ start: '2026-12-18', end: '2026-12-24' });
    expect(presetDays('15d', '2026-12-24').start).toBe('2026-12-10');
    expect(presetDays('30d', '2026-12-24').start).toBe('2026-11-25');
    expect(presetDays('6m', '2026-08-31').start).toBe('2026-02-28');
    expect(presetDays('1y', '2028-02-29').start).toBe('2027-02-28');
  });
  it('uses the India day, not the day of the browser', () => {
    expect(indiaToday(new Date('2026-12-24T18:29:00Z'))).toBe('2026-12-24');
    expect(indiaToday(new Date('2026-12-24T18:31:00Z'))).toBe('2026-12-25');
  });
});
