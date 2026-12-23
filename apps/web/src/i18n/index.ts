import type { Language } from '@maatusanthai/shared';
import { en } from './en.ts';
import { ta } from './ta.ts';

type Widen<T> = T extends string ? string : T extends readonly (infer U)[] ? readonly Widen<U>[] : { [K in keyof T]: Widen<T[K]> };
export type WebText = Widen<typeof en>;
export const text: Record<Language, WebText> = { ta, en };

export interface Section {
  heading: string;
  body: readonly string[];
}
