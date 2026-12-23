/**
 * What the forms the planner fills in are made of: the pieces of a JSON
 * schema, and the checks on what comes back or is read from storage.
 */
import type { TransportMode } from './tripPlan.js';

export const TRANSPORT_MODES: TransportMode[] = ['train', 'bus', 'flight', 'ferry', 'car'];

export type Schema = Record<string, unknown>;
export const text = (description: string): Schema => ({ type: 'string', description });
export const oneOf = (values: string[], description?: string): Schema => ({ type: 'string', enum: values, ...(description && { description }) });
export const amount = (description: string): Schema => ({ type: ['number', 'null'], description });
export const list = (items: Schema, description?: string): Schema => ({ type: 'array', items, ...(description && { description }) });
export const object = (properties: Record<string, Schema>): Schema => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
});

export const MAX_TEXT = 300;
export const MAX_NAME = 120;

export type Raw = Record<string, unknown>;
export const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

export function cleanText(v: unknown, max = MAX_TEXT): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

/** Zero or more, otherwise unknown. */
export function cleanNumber(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;
}

export const oneOfThese = <T extends string>(v: unknown, values: T[]): T | undefined => values.find((x) => x === v);

export const PIN_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const cleanPin = (v: Raw, saved: boolean) => (saved && typeof v.pinId === 'string' && PIN_ID.test(v.pinId) ? { pinId: v.pinId } : {});
