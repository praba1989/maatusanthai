import React, { useEffect } from 'react';

import { useDrafts } from '../src/drafts/DraftsProvider';
import { AddAnimalScreen } from '../src/screens/sell/AddAnimalScreen';
import { allText, cleanup, MASTER, mockApi, press, render, type } from '../test/helpers';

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
