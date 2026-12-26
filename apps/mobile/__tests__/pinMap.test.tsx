import Geolocation from '@react-native-community/geolocation';
import React, { useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';

import { PinMap } from '../src/components/PinMap';
import { MapsContext } from '../src/lib/maps';
import { allText, cleanup, press, render } from '../test/helpers';

const here = { latitude: 11.34, longitude: 77.72 };
const saved = jest.fn();

function Form({ hasMap }: { hasMap: boolean }) {
  const [point, setPoint] = useState<typeof here | null>(null);
  const save = (next: typeof here | null) => {
    saved(next);
    setPoint(next);
  };
  return (
    <MapsContext.Provider value={hasMap}>
      <PinMap value={point} onChange={save} />
    </MapsContext.Provider>
  );
}

const locate = Geolocation.getCurrentPosition as jest.Mock;
const system = Platform.OS;

beforeEach(() => {
  Platform.OS = 'android';
  jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
  locate.mockImplementation((done: (p: { coords: typeof here }) => void) => done({ coords: here }));
});
afterEach(async () => {
  Platform.OS = system;
  jest.restoreAllMocks();
  locate.mockReset();
  saved.mockReset();
  await cleanup();
});

test('with a map key the seller sees the map', async () => {
  const tree = await render(<Form hasMap />);
  expect(tree.root.findAllByProps({ testID: 'map' }).length).toBeGreaterThan(0);
});

test('without a map key the phone gives the place, and the app says it is saved', async () => {
  const tree = await render(<Form hasMap={false} />);
  expect(tree.root.findAllByProps({ testID: 'map' })).toHaveLength(0);
  expect(allText(tree)).not.toContain('The place is saved');
  await press(tree, 'Use my location');
  expect(saved).toHaveBeenCalledWith(here);
  expect(allText(tree)).toContain('The place is saved');
});

test('without a map key a refused or missing location is explained, and nothing is saved', async () => {
  jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
  const tree = await render(<Form hasMap={false} />);
  await press(tree, 'Use my location');
  expect(saved).not.toHaveBeenCalled();
  expect(allText(tree)).toContain('We could not find your place');
  expect(allText(tree)).toContain('Open the phone settings');
});
