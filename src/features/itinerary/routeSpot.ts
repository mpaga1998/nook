/** Which part of a route is on screen: the list of stops, one stop, or that stop's days. */
export interface RouteSpot { stop: number | null; days: boolean }

export const ROUTE_START: RouteSpot = { stop: null, days: false };

/** From the address of a trip page: ?stop=3&days=1. Stops count from 1 there. */
export function readSpot(params: URLSearchParams, stops: number): RouteSpot {
  const n = Number(params.get('stop'));
  return Number.isInteger(n) && n >= 1 && n <= stops ? { stop: n - 1, days: params.get('days') === '1' } : ROUTE_START;
}

export const spotParams = ({ stop, days }: RouteSpot): Record<string, string> =>
  stop === null ? {} : { stop: String(stop + 1), ...(days && { days: '1' }) };
