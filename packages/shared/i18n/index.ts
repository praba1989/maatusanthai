import { en, type Messages } from './en.js';
import { ta } from './ta.js';

export type Language = 'ta' | 'en';
export const languages: readonly Language[] = ['ta', 'en'];
export const messages: Record<Language, Messages> = { ta, en };
export type { Messages };
