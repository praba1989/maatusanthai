import { keptPath } from '../src/lib/files';

it('finds a kept file after iOS moves the app folder', () => {
  expect(keptPath('/old-folder/Documents/drafts/a1.jpg')).toBe('/docs/drafts/a1.jpg');
  expect(keptPath('/docs/drafts/a1.jpg')).toBe('/docs/drafts/a1.jpg');
});
