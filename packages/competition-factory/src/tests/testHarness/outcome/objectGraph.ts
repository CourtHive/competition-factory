import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { getTournamentRecords } from '@Global/state/globalState';

// constants and types
import type { Tournament } from '@Types/tournamentTypes';

/**
 * A value as an object graph: every value, a key holding undefined, and WHICH objects are one object (an object met
 * again is named by where it was first met). An object's keys are read sorted, so the order they were written in is not
 * part of the graph; an array keeps its order. Two graphs are equal where one write leaves what the other leaves,
 * object for object.
 */
export function objectGraph(root: unknown) {
  const met = new Map<object, number>();
  const visit = (value: unknown): unknown => {
    if (value === undefined) return { undefined: true };
    if (value === null || typeof value !== 'object') return value;
    if (met.has(value)) return { met: met.get(value) };
    met.set(value, met.size);
    const entries = Object.entries(value);
    if (!Array.isArray(value)) entries.sort(([a], [b]) => a.localeCompare(b));
    return entries.map(([key, held]) => [key, visit(held)]);
  };
  return visit(root);
}

/** A value as JSON with every object's keys sorted and every array in its order: two writes compare by what they hold. */
export function sortedJson(value: unknown): string {
  const sort = (held: unknown): unknown => {
    if (Array.isArray(held)) return held.map(sort);
    if (!held || typeof held !== 'object') return held;
    const entries = Object.entries(held).sort(([a], [b]) => a.localeCompare(b));
    return Object.fromEntries(entries.map(([key, inner]) => [key, sort(inner)]));
  };
  return JSON.stringify(sort(value));
}

export const storedRecord = () => Object.values(getTournamentRecords())[0] as Tournament;

/**
 * the stored record as an object graph, with the cleared fixture's objects (every matchUp cleared with it shares them)
 * and whatever else is given: a call's result, which can hold objects of the record
 */
export const storedGraph = (...besides: unknown[]) => objectGraph([toBePlayed.score, storedRecord(), ...besides]);
