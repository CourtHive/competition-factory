import { withoutSettleTelemetry } from '@Mutate/matchUps/matchUpStatus/settleTelemetry';
import { hasPositionalReceipts } from '@Helpers/drawTopology/feederReceipts';
import { refusedOnStored, returnedOnStored } from './recordedCall';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { withDraftWrites } from '@Global/state/withDraftWrites';
import { changedProvenanceRefusal } from '../provenanceWrite';
import { withAssignmentWrites } from '../assignmentNotices';
import { withOutcomeWriterNotices } from '../resultNotices';
import { replayedInstants } from '@Tools/replayedInstants';
import { replayedDraws } from '@Tools/replayedDraws';
import { cloneState } from '@Tools/cloneState';
import { stampedInThisCall } from '../ops';
import { applyOwnedPlan } from '../apply';
import { Recording } from '../recording';
import {
  drawMatchUps,
  drawStructures,
  changedMatchUps,
  readBefore,
  recordedOps,
  stampCopies,
  withNoticeMarks,
} from './recordedDiff';

// constants and types
import type { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import type { ResultType, TournamentRecords } from '@Types/factoryTypes';
import type { OutcomeOp } from '../ops';

/** the records one unit's write is made on: the stored ones, or the copy a unit is planned on */
export type PlacementRecords = {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  event?: Event;
  tournamentRecords?: TournamentRecords;
};

export type UnitRecords = PlacementRecords & { tournamentRecord: Tournament };

/**
 * ONE UNIT OF A BULK OUTCOME OR AN AD HOC RESET, OWNED WHOLE. A unit is one bulk
 * outcome, or the reset of one ad hoc matchUp: its scorecard, its line-ups, its blank outcome and its side removals.
 *
 * Planned on a COPY of the record, as the recorder plans a call it has no native plan for (`recordedCall.ts`): the
 * unit's writers run on the copy, and what they changed in the draw is read off it as ops (`recordedDiff.ts`). A unit
 * the copy refuses is returned refused, and the stored record is untouched: a refusal raised after one of the unit's
 * writes, on a TEAM line-up or a later outcome of the unit, is met on the copy. An accepted unit's ops are applied to
 * the stored draw by the outcome reducer (`applyOwnedPlan`), which looks nothing up, validates nothing and reads no
 * clock. The unit's notices are raised again in their order (`announceRecorded`), and its stamps are the instants
 * the copy took, as data.
 *
 * `rehearsed`: the copy accepted the unit, but its write is not carried by ops (it wrote outside the draw, or added or
 * moved a matchUp or a structure). The unit then runs on the stored record with the copy's random draws and clock
 * readings, so it makes the same choices and stamps the same instants. `thrown`: a programming error on the copy, met
 * again on the stored record (a programming error is fixed, not masked). Both are counted (`takeUnitTally`).
 */
export type PlannedUnit =
  | { refused: ResultType }
  | { ops: OutcomeOp[]; result: ResultType; records: PlacementRecords; matchUpId?: string }
  | { rehearsed: true; run: () => ResultType };

export type UnitRun<T extends PlacementRecords = UnitRecords> = (records: T) => ResultType;

const tally = { native: 0, owned: 0, refused: 0, rehearsed: 0 };

/**
 * how many units v2 decided as one call (`native`: refused or written by v2's own decision), and how many were owned as
 * ops, refused on their copy, or rehearsed, since the last read; for the gate's tests
 */
export function takeUnitTally() {
  const taken = { ...tally };
  tally.native = tally.owned = tally.refused = tally.rehearsed = 0;
  return taken;
}

/** every structure and matchUp of the draw, where it stands, and the list each dual holds its lines in */
const placed = (drawDefinition: DrawDefinition): object[] => [
  ...drawStructures(drawDefinition),
  ...drawMatchUps(drawDefinition).flatMap((matchUp) =>
    matchUp.tieMatchUps ? [matchUp, matchUp.tieMatchUps] : [matchUp],
  ),
];

export function planUnit<T extends PlacementRecords>({
  records,
  matchUpId,
  run,
  returnStoredObjects,
  checkWrittenReceipts,
  commitWithWriter,
}: {
  records: T;
  matchUpId?: string;
  run: UnitRun<T>;
  returnStoredObjects?: boolean;
  checkWrittenReceipts?: 'all' | 'new';
  commitWithWriter?: boolean;
}) {
  const stampedBefore = stampedInThisCall(records.drawDefinition);
  const draws = replayedDraws();
  const instants = replayedInstants();
  const { copy, originals } = cloneState(records);
  const { tournamentRecord, drawDefinition, event } = copy;
  const outside = () =>
    JSON.stringify({ tournamentRecord, event, tournamentRecords: copy.tournamentRecords }, (_key, value) =>
      value === drawDefinition ? 0 : value,
    );
  // A manual placement shares the recorder. Only a scoring unit publishes assignment changes.
  const write = (roots: T) => (matchUpId ? withAssignmentWrites(roots, () => run(roots)) : run(roots));
  // run again on the stored record: with the copy's draws and instants, its settle passes counted once
  const rehearsed = (): PlannedUnit => {
    tally.rehearsed += 1;
    const replay = () => draws.replay(() => instants.replay(() => withoutSettleTelemetry(() => write(records))));
    // A hand-placed BYE also rehearses a writer. Only an outcome unit has a source matchUp.
    return { rehearsed: true, run: matchUpId ? () => withOutcomeWriterNotices(records, matchUpId, replay) : replay };
  };
  stampCopies(drawDefinition, stampedBefore);
  let threw = false;
  const planned = withNoticeMarks((readMarks) =>
    withDraftWrites((): PlannedUnit | undefined => {
      const recording = new Recording(drawDefinition);
      const before = { ...readBefore(drawDefinition), placed: placed(drawDefinition), outside: outside() };
      let ran: ResultType | undefined;
      try {
        ran = draws.record(() => instants.record(() => write(copy)));
      } catch {
        threw = true;
        return undefined;
      }
      if (!ran) return undefined;
      if (ran.error) return { refused: returnStoredObjects ? refusedOnStored(ran, originals) : ran };
      if (checkWrittenReceipts) {
        const stored =
          checkWrittenReceipts === 'all'
            ? new Map(drawMatchUps(records.drawDefinition).map((m) => [m.matchUpId, m]))
            : undefined;
        // A forced write can only create a receipt refusal on a match that still has a positional key.
        // recordedOps compares every match later to capture all writes, including receipt removal.
        const include = checkWrittenReceipts === 'new' ? hasPositionalReceipts : undefined;
        const changed = changedMatchUps(drawDefinition, before, include);
        const refusal = changedProvenanceRefusal(changed, stored, () => drawMatchUps(drawDefinition));
        if (refusal) return { refused: refusal };
      }
      // A public BYE exit walk keeps the original writer's first mutation and its own notice sequence.
      // The accepted run below reuses the draft's draws and clock readings.
      if (commitWithWriter) return undefined;
      const after = placed(drawDefinition);
      const moved = after.length !== before.placed.length || after.some((entity, at) => entity !== before.placed[at]);
      if (moved || outside() !== before.outside) return undefined;
      const ops = recordedOps({ drawDefinition, recording, before, marks: readMarks() });
      if (!ops || (returnStoredObjects && !returnedOnStored(ran, originals, drawDefinition))) return undefined;
      return { ops, result: ran, records, matchUpId };
    }),
  );
  if (threw) return { rehearsed: true, run: () => write(records) } as PlannedUnit;
  if (!planned) return rehearsed();
  if ('refused' in planned) tally.refused += 1;
  else tally.owned += 1;
  return planned;
}

/** an accepted unit, written: its ops folded into the stored draw, or its rehearsed run on the stored record */
export function applyUnit(planned: Exclude<PlannedUnit, { refused: ResultType }>, force?: boolean): ResultType {
  if ('rehearsed' in planned) return planned.run();
  const { records, matchUpId, ops, result } = planned;
  const { tournamentRecord, drawDefinition, event } = records;
  const applied = applyOwnedPlan({
    args: {
      force,
      matchUpsMap: getMatchUpsMap({ drawDefinition }),
      request: { matchUpId, flags: { propagateRetirementAsExit: false } },
      tournamentRecord,
      drawDefinition,
      event,
    },
    shape: 'local',
    ops,
  });
  return applied.error ? applied : result;
}

/** the call a unit is when v2 can decide it as one: handed `bound`, it returns `bound.unowned` unwritten where v2 neither
 * refuses nor owns it (`setMatchUpStatus` `bound`) */
export type DirectUnit = (bound: { unowned: ResultType }) => ResultType;

/**
 * ONE UNIT, AT THE COST OF ONE CALL WHERE v2 DECIDES IT. A unit that is one outcome call is first made as that call on
 * the stored record, with `bound`: v2 refuses before its first write (its refusals are planned against the
 * read-only view) or writes a plan it owns (native ops, or a whole-call recording read off a copy), exactly as a single
 * `setMatchUpStatus` does. Only a call v2 would leave to v1 is handed back unwritten, and the unit is then planned whole
 * on a copy (`planUnit`), so v1's own writers never write the stored record from a unit.
 */
export function decideUnit({
  records,
  matchUpId,
  direct,
  run,
}: {
  records: UnitRecords;
  matchUpId: string;
  direct?: DirectUnit;
  run: UnitRun;
}): ResultType {
  if (direct) {
    const bound = { unowned: {} as ResultType };
    const result = direct(bound);
    if (result !== bound.unowned) {
      tally.native += 1;
      return result;
    }
  }
  const planned = planUnit({ records, matchUpId, run });
  return 'refused' in planned ? planned.refused : applyUnit(planned);
}
