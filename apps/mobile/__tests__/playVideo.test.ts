import { Linking } from 'react-native';

import { playVideo } from '../src/lib/playVideo';
import NativePlayer from '../src/specs/NativePlayer';

jest.mock('../src/specs/NativePlayer', () => ({ __esModule: true, default: { play: jest.fn() } }));

test('a video opens in the app and never in the browser', () => {
  const browser = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  playVideo('https://files.test/v.mp4', { close: 'Close', failed: 'Failed' });
  expect(NativePlayer).toMatchObject({ play: expect.any(Function) as unknown });
  expect((NativePlayer as unknown as { play: jest.Mock }).play).toHaveBeenCalledWith('https://files.test/v.mp4', 'Close', 'Failed');
  expect(browser).not.toHaveBeenCalled();
});
