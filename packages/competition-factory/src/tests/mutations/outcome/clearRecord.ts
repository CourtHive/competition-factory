import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { defined } from '@Tests/helpers/defined';
import { isDeepStrictEqual } from 'node:util';
import engine from '@Engines/syncEngine';
import { expect } from 'vitest';

// constants and types
import type { DrawDefinition, MatchUp, Structure } from '@Types/tournamentTypes';
import { RESULTS_DOWNSTREAM } from '@Constants/errorConditionConstants';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { LINEUPS } from '@Constants/extensionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { ResultType } from '@Types/factoryTypes';

export const drawId = 'undo-result';
export const clear = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };

export function expectBlockedClear(result: ResultType, blockingMatchUpId: string) {
  expect(result.success).toBeUndefined();
  expect(result.error).toStrictEqual(RESULTS_DOWNSTREAM);
  expect(result.context).toStrictEqual({ blockingMatchUpId });
}

export function draw() {
  return defined(storedRecord().events?.[0]?.drawDefinitions?.[0], 'stored draw');
}

export function stored(matchUpId: string) {
  function matches(structure: Structure): MatchUp[] {
    return [
      ...(matchUpsOf(structure) ?? []).flatMap((m) => [m, ...(m.tieMatchUps ?? [])]),
      ...(structuresOf(structure) ?? []).flatMap(matches),
    ];
  }
  return defined(
    draw()
      .structures?.flatMap(matches)
      .find((m) => m.matchUpId === matchUpId),
    matchUpId,
  );
}

type Entity = MatchUp | Structure | DrawDefinition;
type Stamped = { content: Entity; stamp: (Date | string | undefined)[] };

/** Compare the record as stored. Test the clock separately, including the presence of the key.
 * A changed child also changes the content of the structure and draw containing it. */
export function snapshot(withoutSeats = false) {
  const record = structuredClone(storedRecord());
  const entities = new Map<string, Stamped>();
  function keep(id: string, content: Entity) {
    const stamp = Object.hasOwn(content, 'updatedAt') ? [content.updatedAt] : [];
    entities.set(id, { content, stamp });
    delete content.updatedAt;
  }
  function visit(structure: Structure) {
    keep('structure ' + structure.structureId, structure);
    for (const m of matchUpsOf(structure) ?? []) {
      keep('match ' + m.matchUpId, m);
      // where a side sits is read from the draw: a copy of it stored with a line-up says nothing
      for (const side of ((withoutSeats && m.sides) || []) as Record<string, unknown>[]) {
        delete side.displaySideNumber;
        delete side.drawPosition;
      }
      for (const line of m.tieMatchUps ?? []) keep('line ' + line.matchUpId, line);
    }
    structuresOf(structure)?.forEach(visit);
  }
  for (const event of record.events ?? []) {
    for (const d of event.drawDefinitions ?? []) {
      keep('draw ' + d.drawId, d);
      d.structures?.forEach(visit);
    }
  }
  return { record, entities };
}

// A first placement and a correction can store an empty BYE differently.
// Ignore only an undefined participantId at this specific propagated position.
export function expectConsolationBye(fresh: ReturnType<typeof snapshot>['record'], drawPosition: number) {
  const actual = snapshot().record;
  for (const record of [fresh, actual]) {
    const structure = record.events?.[0].drawDefinitions?.[0].structures?.find(
      (s) => s.structureName === 'Consolation',
    );
    const bye = defined(positionAssignmentsOf(structure)?.find((a) => a.drawPosition === drawPosition));
    expect(bye).toMatchObject({ bye: true, byeFromPropagation: true });
    expect(bye.participantId).toBeUndefined();
    delete bye.participantId;
  }
  expect(actual).toStrictEqual(fresh);
}

export const frozenInstant = '2026-05-01T12:00:00.000Z';

/** A mutation must name the factory version and the record clock instant even on the
 * first write to a draw. Preserve all other keys, including the tournament's creation data. */
export function expectRestored(before: ReturnType<typeof snapshot>, withoutSeats = false) {
  const actual = snapshot(withoutSeats).record;
  const expected = before.record;
  const stamp = { version: engine.version(), timeStamp: Date.parse(frozenInstant) };
  const original = defined(expected.events?.[0]?.drawDefinitions?.[0]);
  const current = defined(actual.events?.[0]?.drawDefinitions?.[0]);
  const written = { ...original.factory, ...stamp };
  expect(current.factory).toStrictEqual(written);
  if (!isDeepStrictEqual(actual.factory, expected.factory)) {
    expect(actual.factory).toStrictEqual({ ...expected.factory, ...stamp });
  }
  const restored = structuredClone(expected);
  defined(restored.events?.[0]?.drawDefinitions?.[0]).factory = written;
  if (actual.factory) restored.factory = { ...actual.factory };
  expect(actual).toStrictEqual(restored);
}

/** An entry snapshots the team on its dual. A director assigning the same players
 * writes the very same line-up. Check the two full stored sides before clearing and
 * require exactly those sides afterwards. No other field is carried into the expectation. */
export function retainEnteredLineUps(before: ReturnType<typeof snapshot>, count: number) {
  const lineUps: NonNullable<DrawDefinition['lineUps']> = defined(
    firstClassOrExtension({
      element: draw(),
      attribute: 'lineUps',
      name: LINEUPS,
    }),
  );
  const original = defined(before.record.events?.[0].drawDefinitions?.[0].structures?.[0]);
  const duals = defined(matchUpsOf(original)).filter((m) => m.roundNumber === 1 && m.tieMatchUps?.length);
  expect(duals).toHaveLength(count);
  const inContext: HydratedMatchUp[] = defined(
    engine.allDrawMatchUps({ drawId: draw().drawId, inContext: true }).matchUps,
  );
  for (const dual of duals) {
    const match = defined(inContext.find((m) => m.matchUpId === dual.matchUpId));
    const expected = defined(match.sides).map(({ participantId, sideNumber, displaySideNumber, drawPosition }) => {
      const lineUp = defined(lineUps[defined(participantId)]);
      expect(lineUp.length).toBeGreaterThan(0);
      return { sideNumber, drawPosition, displaySideNumber, lineUp };
    });
    expect(dual.sides).toStrictEqual([{ sideNumber: 1 }, { sideNumber: 2 }]);
    expect(stored(dual.matchUpId).sides).toStrictEqual(expected);
    dual.sides = structuredClone(expected);
  }
}

function coordinate(entity: Entity) {
  if ('matchUpId' in entity) {
    if (entity.collectionId) return 'line ' + entity.collectionPosition;
    return [entity.roundNumber, entity.roundPosition].join('/');
  }
  return 'structureId' in entity ? (entity.structureName ?? entity.structureId) : entity.drawId;
}

const millis = (stamp?: Date | string) => (stamp === undefined ? -Infinity : new Date(stamp).getTime());

export function attemptClear(
  matchUpId: string,
  propagateExitStatus = false,
  outcome: object = clear,
  moved?: string[],
) {
  const before = snapshot();
  const result = engine.setMatchUpStatus({ matchUpId, drawId, outcome: structuredClone(outcome), propagateExitStatus });
  const after = snapshot();
  expect([...after.entities.keys()]).toStrictEqual([...before.entities.keys()]);
  for (const [id, prior] of before.entities) {
    const current = defined(after.entities.get(id), id);
    if (isDeepStrictEqual(prior.content, current.content)) {
      if (moved && result.success && !isDeepStrictEqual(current.stamp, prior.stamp)) {
        const source = defined(before.entities.get('match ' + matchUpId) ?? before.entities.get('line ' + matchUpId))
          .content as MatchUp;
        moved.push(`${coordinate(source)} ${source.matchUpStatus} to ${coordinate(prior.content)}`);
        expect(millis(current.stamp[0]), 'restamped ' + id).toBeGreaterThan(millis(prior.stamp[0]));
      } else expect(current.stamp, 'untouched ' + id).toStrictEqual(prior.stamp);
    } else {
      expect(millis(current.stamp[0]), 'changed ' + id).toBeGreaterThan(millis(prior.stamp[0]));
    }
  }
  if (result.error) expect(after.record, 'refused clear').toStrictEqual(before.record);
  return result;
}
