import type { KeyboardTypeOptions } from 'react-native';

import NativeSpeech from '../specs/NativeSpeech';
import { spokenNumber, spokenPhone } from './spokenNumber';

/** False on iPhones for now: there the keyboard has its own microphone. */
export const canListen = () => NativeSpeech !== null;

/** Listens once. Gives the guesses, best first; empty when the person closed the window. */
export async function listen(language: 'ta' | 'en', prompt: string): Promise<ReadonlyArray<string>> {
  if (!NativeSpeech) throw new Error('unavailable');
  return NativeSpeech.listen(language === 'ta' ? 'ta-IN' : 'en-IN', prompt);
}

interface Field {
  value: string;
  keyboardType?: KeyboardTypeOptions | undefined;
  multiline?: boolean | undefined;
  maxLength?: number | undefined;
}

/** What to write in the field, or null when no guess fits it. A long text grows; other fields are replaced. */
export function heardFor(field: Field, guesses: ReadonlyArray<string>): string | null {
  for (const guess of guesses) {
    const said = guess.trim();
    if (!said) continue;
    if (field.keyboardType === 'phone-pad') {
      const phone = spokenPhone(said);
      if (phone) return phone;
    } else if (field.keyboardType === 'number-pad' || field.keyboardType === 'decimal-pad') {
      const number = spokenNumber(said);
      const fits = number !== null && (field.keyboardType === 'decimal-pad' || Number.isInteger(number)) && String(number).length <= (field.maxLength ?? 8);
      if (fits) return String(number);
    } else {
      const whole = field.multiline && field.value.trim() ? `${field.value.trimEnd()} ${said}` : said;
      return whole.slice(0, field.maxLength);
    }
  }
  return null;
}
