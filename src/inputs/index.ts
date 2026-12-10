import { pdfInput } from './pdf';
import type { InputFormat } from './types';

/** Every supported input type. Add new ones here. */
export const INPUTS: InputFormat[] = [pdfInput];

export const ACCEPT = INPUTS.flatMap((i) => i.accept).join(',');

export function findInput(file: File): InputFormat | undefined {
  return INPUTS.find((i) => i.matches(file));
}

export type * from './types';
