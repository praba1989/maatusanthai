import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { type ReactElement } from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider } from '../src/auth';
import { DraftsProvider } from '../src/drafts/DraftsProvider';
import { I18nProvider } from '../src/i18n';
import { setAccessToken, setRefreshToken } from '../src/lib/tokens';
import { ViewModeProvider } from '../src/viewMode';

export const metrics = { frame: { x: 0, y: 0, width: 360, height: 640 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

type Handler = (body: unknown, url: URL) => { status?: number; body: unknown };
export type Routes = Record<string, Handler | { status?: number; body: unknown }>;

export interface Call {
  method: string;
  path: string;
  body: unknown;
}

/** A fake API: keys are "METHOD /path". Unknown routes answer 404. Records every call. */
export function mockApi(routes: Routes): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(request.url);
    const text = request.method === 'GET' ? '' : await request.text();
    const body: unknown = text ? JSON.parse(text) : null;
    calls.push({ method: request.method, path: url.pathname, body });
    const route = routes[`${request.method} ${url.pathname}`];
    const answer = typeof route === 'function' ? route(body, url) : (route ?? { status: 404, body: { code: 'not_found', message: '', details: null } });
    return new Response(answer.status === 204 ? null : JSON.stringify(answer.body), { status: answer.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return calls;
}

export const ME = {
  id: 1,
  name: 'Murugan',
  phone_last4: '3210',
  alternate_phone_last4: '1111',
  account_type: 'farmer',
  language: 'ta',
  profile_complete: true,
  has_pin: true,
  state: null,
  district: null,
  taluk: null,
  village: null,
};

export const MASTER = {
  declaration_version: 'v1',
  animal_types: [
    { id: 1, code: 'cow', name_en: 'Cow', name_ta: 'பசு', breeds: [{ id: 11, name_en: 'Kangayam', name_ta: 'காங்கேயம்' }] },
    { id: 2, code: 'goat', name_en: 'Goat', name_ta: 'ஆடு', breeds: [] },
  ],
  rejection_reasons: [{ id: 1, code: 'blurry_photo', text_en: 'Photo is not clear', text_ta: 'புகைப்படம் தெளிவாக இல்லை' }],
};

let client: QueryClient | undefined;
let tree: ReactTestRenderer.ReactTestRenderer | undefined;

export async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });
  }
}

export async function render(element: ReactElement, language: 'ta' | 'en' | null = 'en', insets = metrics.insets): Promise<ReactTestRenderer.ReactTestRenderer> {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } } });
  const queryClient = client;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={{ ...metrics, insets }}>
        <QueryClientProvider client={queryClient}>
          <I18nProvider {...(language ? { initial: language } : {})}>
            <AuthProvider>
              <ViewModeProvider>
                <DraftsProvider>{element}</DraftsProvider>
              </ViewModeProvider>
            </AuthProvider>
          </I18nProvider>
        </QueryClientProvider>
      </SafeAreaProvider>,
    );
  });
  await flush();
  if (!tree) throw new Error('not rendered');
  return tree;
}

/** Every visible string on the screen, joined. */
export function allText(rendered: ReactTestRenderer.ReactTestRenderer): string {
  const parts: string[] = [];
  const walk = (node: ReactTestRenderer.ReactTestRendererJSON | ReactTestRenderer.ReactTestRendererJSON[] | string | null) => {
    if (node === null) return;
    if (typeof node === 'string') parts.push(node);
    else if (Array.isArray(node)) node.forEach(walk);
    else node.children?.forEach(walk);
  };
  walk(rendered.toJSON());
  return parts.join(' ');
}

/** Presses the button whose visible text is exactly `label`. */
export async function press(rendered: ReactTestRenderer.ReactTestRenderer, label: string): Promise<void> {
  const find = () => rendered.root
    .findAll((node) => ['button', 'radio', 'tab'].includes(node.props.accessibilityRole) && typeof node.props.onPress === 'function')
    .find((node) => node.props.accessibilityLabel === label || node.findAll((child) => child.props.children === label).length > 0);
  // On a busy computer the page may still be loading.
  let button = find();
  for (const end = Date.now() + 2000; !button && Date.now() < end; button = find()) await flush();
  if (!button) throw new Error(`No button "${label}"`);
  const { onPress } = button.props as { onPress: () => void };
  await act(async () => {
    onPress();
  });
  await flush();
}

export async function type(rendered: ReactTestRenderer.ReactTestRenderer, testID: string, value: string): Promise<void> {
  const input = rendered.root.find((node) => node.props.testID === testID && typeof node.props.onChangeText === 'function');
  await act(async () => {
    input.props.onChangeText(value);
  });
  await flush();
}

export async function cleanup(): Promise<void> {
  act(() => tree?.unmount());
  tree = undefined;
  client?.clear();
  await AsyncStorage.clear();
  await setRefreshToken(null);
  setAccessToken(null);
}
