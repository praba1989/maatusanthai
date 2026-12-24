import React from 'react';

import { BottomNav } from '../src/components/BottomNav';
import { SellBanner } from '../src/components/SellBanner';
import { TypeBar } from '../src/components/TypeBar';
import { allText, cleanup, MASTER, mockApi, press, render } from '../test/helpers';

afterEach(cleanup);

test('the bottom menu names every page, marks the open one and opens the others', async () => {
  mockApi({});
  const onTab = jest.fn();
  const onPost = jest.fn();
  const tree = await render(<BottomNav current="home" onTab={onTab} onPost={onPost} />, 'ta');
  for (const word of ['முகப்பு', 'விசாரணை', 'சேமித்தவை', 'என் பக்கம்']) expect(allText(tree)).toContain(word);
  const home = tree.root.findAll((n) => n.props.testID === 'tab-home' && n.props.accessibilityState !== undefined)[0];
  expect(home?.props.accessibilityState).toEqual({ selected: true });
  await press(tree, 'சேமித்தவை');
  expect(onTab).toHaveBeenCalledWith('saved');
  await press(tree, 'கால்நடையைப் பதிவிடு');
  expect(onPost).toHaveBeenCalledTimes(1);
});

test('the banner starts a new post', async () => {
  mockApi({});
  const onPress = jest.fn();
  const tree = await render(<SellBanner onPress={onPress} />);
  await press(tree, 'Post animal');
  expect(onPress).toHaveBeenCalledTimes(1);
});

test('the line of animal types chooses one, shows all again, and counts the filters', async () => {
  mockApi({ 'GET /master-data': { status: 200, body: MASTER } });
  const onChange = jest.fn();
  const tree = await render(<TypeBar value={1} onChange={onChange} onFilters={jest.fn()} activeFilters={2} />);
  expect(allText(tree)).toContain('Filters (2)');
  await press(tree, 'All');
  expect(onChange).toHaveBeenLastCalledWith(null);
  await press(tree, 'Cow');
  expect(onChange).toHaveBeenLastCalledWith(1);
});
