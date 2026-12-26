import React, { useState } from 'react';

import { TextField } from '../src/components/TextField';
import { heardFor } from '../src/lib/listen';
import { spokenNumber, spokenPhone } from '../src/lib/spokenNumber';
import NativeSpeech from '../src/specs/NativeSpeech';
import { allText, cleanup, mockApi, press, render } from '../test/helpers';

jest.mock('../src/specs/NativeSpeech', () => ({ __esModule: true, default: { listen: jest.fn() } }));
const listen = jest.mocked((NativeSpeech as unknown as { listen: (language: string, prompt: string) => Promise<string[]> }).listen);

afterEach(cleanup);

test.each([
  ['75000', 75000], ['75,000', 75000], ['₹1,20,000', 120000], ['75 ஆயிரம்', 75000], ['75ஆயிரம் ரூபாய்', 75000], ['எழுபத்தைந்தாயிரம்', 75000],
  ['எழுபத்தி ஐந்தாயிரம் ரூபாய்', 75000], ['எழுபத்தைந்து ஆயிரம்', 75000], ['ஒரு லட்சம்', 100000], ['ஒன்றரை லட்சம்', 150000], ['1.5 லட்சம்', 150000], ['1.1 லட்சம்', 110000],
  ['ஒரு லட்சத்து இருபதாயிரம்', 120000], ['1 லட்சத்து 20 ஆயிரம்', 120000], ['நாற்பத்தைந்தாயிரத்து ஐநூறு', 45500], ['மூவாயிரம்', 3000], ['ஆயிரம்', 1000],
  ['தொண்ணூற்றி ஒன்பதாயிரம்', 99000], ['இருபத்தெட்டாயிரம்', 28000], ['தொள்ளாயிரம்', 900], ['நூற்றி இருபது', 120], ['ஐந்தரை', 5.5], ['ஐந்து வயது', 5], ['3 years', 3], ['பத்து லிட்டர்', 10],
  ['one lakh twenty thousand', 120000], ['seventy five thousand rupees', 75000], ['seventy-five thousand', 75000], ['two hundred and fifty', 250], ['7.5', 7.5],
])('"%s" is %d', (said, value) => expect(spokenNumber(said)).toBe(value));

// A wrong price is worse than asking again.
test.each(['நல்ல மாடு', '75 000', '2 வருடம் 6 மாதம்', 'ஆயிரம் லட்சம்', '75 மாடு', 'ஐந்து ஆறு', '', 'ரூபாய்'])('"%s" is not taken as a number', (said) => expect(spokenNumber(said)).toBeNull());

test('a mobile number is taken only when all ten digits are there', () => {
  expect(spokenPhone('98765 43210')).toBe('9876543210');
  expect(spokenPhone('+91 98765 43210')).toBe('9876543210');
  expect(spokenPhone('ஒன்பது எட்டு ஏழு ஆறு ஐந்து நான்கு மூன்று இரண்டு ஒன்று பூஜ்ஜியம்')).toBe('9876543210');
  expect(spokenPhone('98765')).toBeNull();
  expect(spokenPhone('என் நம்பர் 9876543210')).toBeNull();
});

test('the first guess that fits the field is used, and a long text grows', () => {
  expect(heardFor({ value: '', keyboardType: 'number-pad' }, ['எழு பத்தைந்து மாடு', '75 ஆயிரம்'])).toBe('75000');
  expect(heardFor({ value: '', keyboardType: 'number-pad' }, ['5.5'])).toBeNull();
  expect(heardFor({ value: '', keyboardType: 'number-pad', maxLength: 2 }, ['100'])).toBeNull();
  expect(heardFor({ value: 'நல்ல பசு.', multiline: true, maxLength: 1000 }, ['பால் தரும்'])).toBe('நல்ல பசு. பால் தரும்');
  expect(heardFor({ value: 'old' }, ['காங்கேயம்'])).toBe('காங்கேயம்');
});

function Price({ secure = false }: { secure?: boolean }) {
  const [value, setValue] = useState('');
  return <TextField label="Price" value={value} onChangeText={setValue} keyboardType="number-pad" secure={secure} placeholder={`now ${value}`} testID="price" />;
}
const shown = (tree: Awaited<ReturnType<typeof render>>): unknown => tree.root.findAll((n) => n.props.testID === 'price')[0]?.props.value;

test('speaking fills the field in Tamil, and an unclear answer changes nothing', async () => {
  mockApi({});
  const tree = await render(<Price />, 'ta');
  const mic = 'தட்டச்சு செய்யாமல் பேசுங்கள்: Price';
  listen.mockResolvedValueOnce(['75 ஆயிரம்']);
  await press(tree, mic);
  expect(listen).toHaveBeenCalledWith('ta-IN', 'Price');
  expect(shown(tree)).toBe('75000');
  listen.mockResolvedValueOnce(['நல்ல மாடு']);
  await press(tree, mic);
  expect(shown(tree)).toBe('75000');
  expect(allText(tree)).toContain('சரியாகப் புரியவில்லை');
  listen.mockResolvedValueOnce([]);
  await press(tree, mic);
  expect(allText(tree)).not.toContain('சரியாகப் புரியவில்லை');
});

test('a phone without a speech app says so, and a PIN has no microphone', async () => {
  mockApi({});
  const tree = await render(<Price />);
  listen.mockRejectedValueOnce(new Error('unavailable'));
  await press(tree, 'Speak instead of typing: Price');
  expect(allText(tree)).toContain('Speaking does not work on this phone');
  await cleanup();
  await expect(press(await render(<Price secure />), 'Speak instead of typing: Price')).rejects.toThrow('No button');
});
