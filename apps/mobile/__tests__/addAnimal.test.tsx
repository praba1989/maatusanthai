import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect } from 'react';
import { Switch } from 'react-native';
import { act } from 'react-test-renderer';

import { useDrafts } from '../src/drafts/DraftsProvider';
import { draftFields } from '../src/drafts/fields';
import { emptyDraft } from '../src/drafts/types';
import { putFile } from '../src/lib/files';
import { AddAnimalScreen } from '../src/screens/sell/AddAnimalScreen';
import { allText, cleanup, flush, MASTER, ME, mockApi, press, render, type } from '../test/helpers';

jest.mock('../src/lib/tokens', () => ({
  getAccessToken: () => 'access',
  setAccessToken: () => undefined,
  getRefreshToken: () => Promise.resolve('refresh'),
  setRefreshToken: () => Promise.resolve(),
}));
jest.mock('../src/lib/files', () => ({ ...jest.requireActual<object>('../src/lib/files'), putFile: jest.fn() }));

afterEach(cleanup);

/** Creates a draft the way My animals does, then opens the form for it. */
function NewDraft() {
  const { ready, drafts, create } = useDrafts();
  useEffect(() => {
    if (ready && drafts.length === 0) create();
  }, [ready, drafts.length, create]);
  const draft = drafts[0];
  return draft ? <AddAnimalScreen localId={draft.localId} onBack={jest.fn()} onDone={jest.fn()} onProfile={jest.fn()} /> : null;
}

test('each step asks for what is missing, and refuses animals under six months', async () => {
  mockApi({ 'GET /master-data': { body: MASTER } });
  const tree = await render(<NewDraft />);
  expect(allText(tree)).toContain('Step 1 of 5');
  await press(tree, 'Next');
  expect(allText(tree)).toContain('Please fill in');

  await press(tree, 'Cow');
  await press(tree, 'Next');
  expect(allText(tree)).toContain('Step 2 of 5');
  expect(allText(tree)).toContain('Kangayam');

  await type(tree, 'price', '30000');
  await press(tree, 'Next');
  expect(allText(tree)).toContain('Please fill in: Age (years)');

  await type(tree, 'age-years', '0');
  await press(tree, 'Next');
  expect(allText(tree)).toContain('Animals under six months cannot be posted');

  await type(tree, 'age-years', '3');
  await press(tree, 'Next');
  expect(allText(tree)).toContain('Step 3 of 5');
});

/** A finished post on its last page, with a video that is still on the phone. */
async function lastPage() {
  await AsyncStorage.setItem('me', JSON.stringify(ME));
  const file = { path: 'v.mp4', contentType: 'video/mp4', size: 9, progress: 0, error: null };
  const draft = {
    ...emptyDraft('d'), serverId: 9, animalTypeId: 1, ageYears: '3', price: '30000', step: 5,
    media: [{ ...file, localId: 'v', kind: 'video' as const, serverId: null, state: 'waiting' as const }],
  };
  await AsyncStorage.setItem(`drafts:${ME.id}`, JSON.stringify([{ ...draft, synced: draftFields(draft) }]));
  const calls = mockApi({
    'POST /auth/refresh': { body: { access_token: 'a', refresh_token: 'r' } }, 'GET /me': { body: ME }, 'GET /master-data': { body: MASTER },
    'POST /media/upload-url': { body: { media_id: 3, upload_url: 'https://files.test/v', headers: {} } }, 'POST /media/complete': { body: {} }, 'POST /listings/9/submit': { body: {} },
  });
  const tree = await render(<NewDraft />);
  for (const item of tree.root.findAllByType(Switch)) await act(async () => { item.props.onValueChange(true); await Promise.resolve(); });
  return { tree, sent: () => calls.filter((c) => c.path === '/listings/9/submit').length };
}

test('sending while a video uploads shows the percent, waits, and then sends by itself', async () => {
  let finish: (status: number) => void = () => undefined;
  jest.mocked(putFile).mockImplementation((_url, _headers, _path, onProgress) => {
    onProgress(0.4);
    return new Promise((resolve) => (finish = resolve));
  });
  const { tree, sent } = await lastPage();
  // The upload starts by itself first, as it does on the phone.
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 1700)));
  expect(putFile).toHaveBeenCalledTimes(1);
  await press(tree, 'Send for approval');
  expect(allText(tree)).toContain('Uploading 40%');
  expect(sent()).toBe(0);
  finish(200);
  await flush();
  expect(sent()).toBe(1);
  expect(putFile).toHaveBeenCalledTimes(1);
});

test('a video that does not arrive is said clearly, not shown as getting ready', async () => {
  jest.mocked(putFile).mockRejectedValue(new Error('ETIMEDOUT'));
  const { tree, sent } = await lastPage();
  await press(tree, 'Send for approval');
  expect(allText(tree)).toContain('did not arrive');
  expect(sent()).toBe(0);
});
