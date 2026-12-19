import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { drawInvariants } from './drawInvariants';
import { objectGraph } from './objectGraph';
import { isDeepStrictEqual as equal } from 'node:util';

// constants and types
import type { DrawDefinition, MatchUp, Structure, Tournament } from '@Types/tournamentTypes';

type SavedCall = { record: Tournament; drawDefinition: DrawDefinition };
type Variant<T> = { name: string; change: (call: T) => void };
type Observation = { record: Tournament; result: unknown; notices: unknown[] };
type Planner<T> = (call: T) => Observation;
type Difference = { kind: string; path: string };

function members(structures: Structure[] = []): MatchUp[] {
  return structures.flatMap((structure) => matchUpsOf(structure) ?? members(structuresOf(structure)));
}

/** Each edit starts from the original. Include the full record as a control. */
export function* savedDrawVariants({ drawDefinition }: SavedCall): Generator<Variant<SavedCall>> {
  yield { name: 'original', change: () => undefined };
  if (drawDefinition.links)
    yield {
      name: 'links',
      change: (call) => {
        delete call.drawDefinition.links;
      },
    };
  for (const [index, match] of members(drawDefinition.structures).entries()) {
    const fields = ['winnerMatchUpId', 'loserMatchUpId', 'matchUpStatus', 'sideExitProvenance', 'scoredTime'] as const;
    for (const key of fields) {
      if (key === 'scoredTime' ? !Object.hasOwn(match.schedule ?? {}, key) : !Object.hasOwn(match, key)) continue;
      yield {
        name: match.matchUpId + '/' + key,
        change: (call) => {
          const target = members(call.drawDefinition.structures)[index];
          if (target?.matchUpId !== match.matchUpId) throw Error('variant applied to a different draw');
          if (key !== 'scoredTime') delete target[key];
          else if (target.schedule) delete target.schedule.scoredTime;
        },
      };
    }
  }
}

function kindOf(path: string) {
  if (/\.(scoredTime|updatedAt|createdAt)\b/.test(path)) return 'time';
  if (/\.(score|winningSide|matchUpStatus)\b/.test(path)) return 'result';
  if (/\.(drawPositions|positionAssignments)\b/.test(path)) return 'position';
  if (/\.(sides|lineUp|lineUps)\b/.test(path)) return 'side';
  if (path.includes('.sideExitProvenance')) return 'origin';
  return 'record';
}

/** Compare presence as well as value. Keep the first path for each kind, including an own undefined key. */
function recordDifferences(left: Tournament, right: Tournament, add: (kind: string, path: string) => void) {
  const seen = new WeakMap<object, WeakSet<object>>();
  function visit(a: unknown, b: unknown, path: string) {
    if (Object.is(a, b)) return;
    if (
      !a ||
      !b ||
      typeof a !== 'object' ||
      typeof b !== 'object' ||
      a instanceof Date ||
      b instanceof Date ||
      Array.isArray(a) !== Array.isArray(b)
    ) {
      if (!equal(a, b)) add(kindOf(path), path);
      return;
    }
    if (seen.get(a)?.has(b)) return;
    if (!seen.has(a)) seen.set(a, new WeakSet());
    seen.get(a)?.add(b);
    if (Array.isArray(a) && Array.isArray(b) && a.length !== b.length) add(kindOf(path), path + '.length');
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const at = path + '.' + k;
      if (Object.hasOwn(a, k) !== Object.hasOwn(b, k)) {
        const defined = Reflect.get(Object.hasOwn(a, k) ? a : b, k) !== undefined;
        const empty = Object.hasOwn(b, k) ? 'undefined-added' : 'undefined-removed';
        add(defined ? kindOf(at) : empty, at);
      } else visit(Reflect.get(a, k), Reflect.get(b, k), at);
    }
  }
  visit(left, right, 'record');
}

function noticesDiffer(left: unknown[], right: unknown[]) {
  if (left.length !== right.length) return 'notice-count';
  const remaining = [...right];
  for (const item of left) {
    const index = remaining.findIndex((other) => equal(item, other));
    if (index < 0) return 'notice-payload';
    remaining.splice(index, 1);
  }
  return 'notice-order';
}

/**
 * Supply two synchronous adapters with the same clock and random stream. Each returns the actual stored
 * record, raw result and notices in delivery order. A thrown adapter fails the challenge. To compare throws,
 * capture them as results in the adapter and return the post-throw record too.
 */
export function* compareSavedDraws<T extends SavedCall>({
  call,
  reference,
  candidate,
  variants = savedDrawVariants(call),
}: {
  call: T;
  reference: Planner<T>;
  candidate: Planner<T>;
  variants?: Iterable<Variant<T>>;
}) {
  if (!call.record.events?.some((event) => event.drawDefinitions?.includes(call.drawDefinition)))
    throw Error('The variant must edit the draw in the stored record');
  for (const { name, change } of variants) {
    const prepared = structuredClone(call);
    change(prepared);
    const play = (run: Planner<T>) => {
      const output = run(structuredClone(prepared));
      const violations = drawInvariants(output.record, prepared.record);
      // Freeze aliases between result and record before the next adapter loads the engine.
      return structuredClone({ ...output, violations });
    };
    const before = play(reference);
    const after = play(candidate);
    const differences: Difference[] = [];
    const add = (kind: string, path: string) => {
      if (!differences.some((d) => d.kind === kind)) differences.push({ kind, path });
    };
    if (!equal(before.record, after.record)) {
      recordDifferences(before.record, after.record, add);
      if (!differences.length) add('record', 'record');
    }
    if (!equal(before.result, after.result)) add('return', 'result');
    if (
      !differences.length &&
      !equal(objectGraph([before.record, before.result]), objectGraph([after.record, after.result]))
    )
      add('sharing', 'record or result');
    if (!equal(before.notices, after.notices)) add(noticesDiffer(before.notices, after.notices), 'notices');
    if (!equal(before.violations, after.violations)) add('invariant', 'violations');
    yield { name, differences, before, after };
  }
}
