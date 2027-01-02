import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { setSubscriptions } from '@Global/state/globalState';
import { at, drawId, generate, matches, played, standing } from './ruleExamples/standingDraw';
import { threeSingles } from './ruleExamples/teamFreshDraw';
import { defined } from '@Tests/helpers/defined';
import { draw, stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { expect } from 'vitest';

// constants
import { COMPLETED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import { PAGE_PLAYOFF } from '@Constants/drawDefinitionConstants';

export const main = (round: number, position = 1) => at('Main', round, position).matchUpId;

export function start({
  drawType,
  drawSize = 8,
  byes = [],
  named = false,
  required = false,
  keep = (n) => n % 2 === 1,
  eventType = SINGLES,
  lines = false,
  doubleExitPropagateBye = true,
}: {
  drawType: string;
  drawSize?: number;
  byes?: number[];
  named?: boolean;
  required?: boolean;
  keep?: (n: number) => boolean;
  eventType?: string;
  lines?: boolean;
  doubleExitPropagateBye?: boolean;
}) {
  setSubscriptions({ subscriptions: {} });
  setClock('2026-10-25T00:01:00.000Z');
  const team = eventType === TEAM;
  generate(
    {
      drawType,
      idPrefix: 'm',
      drawSize,
      participantsCount: drawSize - byes.filter((n) => n <= drawSize).length,
      automated: false,
      eventType,
      ...(team && { tieFormat: threeSingles }),
    },
    {
      ...(!required && { scoring: { requireParticipantsForScoring: false } }),
      progression: { doubleExitPropagateBye },
    },
  );
  const structures = defined(draw().structures);
  const first = defined(structures[0]);
  for (const drawPosition of byes)
    expect(engine.assignDrawPositionBye({ drawId, structureId: first.structureId, drawPosition }).success).toBe(true);
  const entries = defined(draw().entries);
  let index = 0;
  for (const structure of drawType === PAGE_PLAYOFF ? structures.filter((s) => s.stage === 'MAIN') : [first]) {
    const positions = defined(positionAssignmentsOf(structure))
      .map((a) => a.drawPosition)
      .sort((a, b) => a - b);
    for (const drawPosition of positions) {
      if (byes.includes(drawPosition)) continue;
      const participantId = entries[index++]?.participantId;
      if (!participantId || (!named && !keep(drawType === PAGE_PLAYOFF ? index : drawPosition))) continue;
      expect(
        engine.assignDrawPosition({ drawId, structureId: structure.structureId, drawPosition, participantId }).success,
      ).toBe(true);
    }
  }
  if (lines) expect(generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId }).success).toBe(true);

  function put(matchUpId: string, outcome: object, flags: object = {}) {
    const prepared = structuredClone(storedRecord());
    const call = playCall({
      prepared,
      params: { drawId, matchUpId, outcome, ...(team && !lines && { disableAutoCalc: true }), ...flags },
    });
    expect(call.result.success, JSON.stringify(call.result)).toBe(true);
    assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
    return call;
  }

  function score(id: string, winningSide: number, flags: object = {}, scoreString = '6-1 6-1') {
    if (lines) {
      const pair = defined(stored(id).tieMatchUps).slice(0, 2);
      expect(pair).toHaveLength(2);
      for (const line of pair) put(line.matchUpId, played(winningSide, scoreString), flags);
    } else if (team) {
      const set = {
        setNumber: 1,
        side1Score: winningSide === 1 ? 2 : 0,
        side2Score: winningSide === 2 ? 2 : 0,
        winningSide,
      };
      put(id, { matchUpStatus: COMPLETED, winningSide, score: { sets: [set] } }, flags);
    } else put(id, played(winningSide, scoreString), flags);
  }
  return { put, score };
}

// Compare by place. An unused place and a cleared one both read as ready to play.
export function read() {
  return structuredClone({
    draw: standing().map((m) => ({ ...m, status: m.status ?? TO_BE_PLAYED })),
    assignments: draw().structures?.map((s) => positionAssignmentsOf(s)),
    results: matches()
      .map(({ matchUpId }) => {
        const raw = stored(matchUpId);
        return {
          matchUpId,
          receipts: raw.sideExitProvenance ?? {},
          score: { scoreStringSide1: '', scoreStringSide2: '', sets: [], ...raw.score },
        };
      })
      .sort((a, b) => a.matchUpId.localeCompare(b.matchUpId)),
  });
}
