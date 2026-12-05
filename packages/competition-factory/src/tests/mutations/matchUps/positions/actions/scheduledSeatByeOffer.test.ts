import { getInvariantViolations, describeViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { MATCHUP_HAS_SCHEDULING } from '@Constants/errorConditionConstants';
import { ASSIGN_BYE } from '@Constants/positionActionConstants';
import { topicConstants } from '@Constants/topicConstants';
import { BYE } from '@Constants/matchUpStatusConstants';

// An operator BYE at a seat whose matchUp holds a court or a time is refused `MATCHUP_HAS_SCHEDULING` until the caller
// says whether the placement is kept or released. The BYE that positionActions offers at such a seat carries a
// `preserveScheduling` placeholder with no value, so the client knows to ask before it sends. Found by randomized
// testing: in a ROUND_ROBIN the offer sent unchanged was always refused, and nothing in it said why.

const SCHEDULED_TIME = '09:00';
const SCHEDULED_DATE = '2026-04-01';

function generate(drawType: string) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType, drawSize: 8, participantsCount: 8, automated: false }],
    startDate: SCHEDULED_DATE,
    setState: true,
    nonRandom: 1,
  });
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { structureId } = drawDefinition.structures[0];
  return { drawId, structureId };
}

/** schedules the first matchUp holding `drawPosition`, and returns it with every matchUp that holds no scheduling */
function scheduleSeat(drawId: string, drawPosition: number) {
  const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: false });
  const scheduled = matchUps.find((matchUp) => matchUp.drawPositions?.includes(drawPosition));
  const result: any = tournamentEngine.addMatchUpScheduleItems({
    schedule: { scheduledDate: SCHEDULED_DATE, scheduledTime: SCHEDULED_TIME },
    matchUpId: scheduled.matchUpId,
    drawId,
  });
  expect(result.success).toEqual(true);
  return scheduled.matchUpId;
}

function byeOffer(drawId: string, structureId: string, drawPosition: number) {
  const result: any = tournamentEngine.positionActions({ drawId, structureId, drawPosition });
  expect(result.success).toEqual(true);
  const offers = result.validActions.filter((action) => action.type === ASSIGN_BYE);
  expect(offers.length).toEqual(1);
  return offers[0];
}

function readMatchUp(drawId: string, matchUpId: string) {
  return tournamentEngine.findMatchUp({ drawId, matchUpId }).matchUp;
}

function issuesOf(drawId: string): string[] {
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const matchUps = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  const inconsistencies = (tournamentEngine.getStructureInconsistencies({ drawId }) as any).inconsistencies ?? [];
  const drawInconsistencies = (tournamentEngine.getDrawInconsistencies({ drawId }) as any).inconsistencies ?? [];
  const violations = getInvariantViolations({ matchUps, drawDefinition });
  return [
    ...inconsistencies.map((issue) => JSON.stringify(issue)),
    ...drawInconsistencies.map((issue) => JSON.stringify(issue)),
    ...(violations.length ? [describeViolations(violations)] : []),
  ];
}

/** sends `payload` and reports what it did to the stored record and which notices it announced */
function send(method: string, payload: any) {
  const before = JSON.stringify(getTournamentRecord(tournamentEngine.getTournamentId()));
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(Object.values(topicConstants).map((topic) => [topic, () => notices.push(topic)])),
  });
  const result: any = tournamentEngine[method](payload);
  setSubscriptions({ subscriptions: {} });
  const unchanged = JSON.stringify(getTournamentRecord(tournamentEngine.getTournamentId())) === before;
  return { result, unchanged, notices };
}

describe.each([
  [ROUND_ROBIN, 3, 7],
  [SINGLE_ELIMINATION, 1, 5],
])('%s: the BYE offered at a scheduled seat asks for preserveScheduling', (drawType, scheduledSeat, quietSeat) => {
  it('marks the scheduled seat, and only that seat', () => {
    const { drawId, structureId } = generate(drawType);
    scheduleSeat(drawId, scheduledSeat);

    const marked = byeOffer(drawId, structureId, scheduledSeat);
    expect(Object.hasOwn(marked.payload, 'preserveScheduling')).toEqual(true);
    expect(marked.payload.preserveScheduling).toBeUndefined();

    // a seat whose matchUps hold no scheduling is offered exactly what it was offered before
    const quiet = byeOffer(drawId, structureId, quietSeat);
    expect(quiet.payload).toEqual({
      structureId: marked.payload.structureId,
      drawPosition: quietSeat,
      isPositionAction: true,
      drawId,
    });
    expect(Object.hasOwn(quiet.payload, 'preserveScheduling')).toEqual(false);
  });

  it('sent unchanged, the marked offer is refused and writes nothing', () => {
    const { drawId, structureId } = generate(drawType);
    scheduleSeat(drawId, scheduledSeat);
    const { method, payload } = byeOffer(drawId, structureId, scheduledSeat);

    const { result, unchanged, notices } = send(method, payload);
    expect(result.error).toEqual(MATCHUP_HAS_SCHEDULING);
    expect(unchanged).toEqual(true);
    expect(notices).toEqual([]);
  });

  it('resent with preserveScheduling: true, the BYE is placed and keeps the placement', () => {
    const { drawId, structureId } = generate(drawType);
    const matchUpId = scheduleSeat(drawId, scheduledSeat);
    const { method, payload } = byeOffer(drawId, structureId, scheduledSeat);

    const { result } = send(method, { ...payload, preserveScheduling: true });
    expect(result.success).toEqual(true);

    const matchUp = readMatchUp(drawId, matchUpId);
    expect(matchUp.matchUpStatus).toEqual(BYE);
    expect(matchUp.schedule?.scheduledTime).toEqual(SCHEDULED_TIME);
    expect(issuesOf(drawId)).toEqual([]);
  });

  it('resent with preserveScheduling: false, the BYE is placed and releases the placement', () => {
    const { drawId, structureId } = generate(drawType);
    const matchUpId = scheduleSeat(drawId, scheduledSeat);
    const { method, payload } = byeOffer(drawId, structureId, scheduledSeat);

    const { result } = send(method, { ...payload, preserveScheduling: false });
    expect(result.success).toEqual(true);

    const matchUp = readMatchUp(drawId, matchUpId);
    expect(matchUp.matchUpStatus).toEqual(BYE);
    expect(matchUp.schedule?.scheduledTime).toBeUndefined();
    expect(matchUp.schedule?.scheduledDate).toBeUndefined();
    expect(issuesOf(drawId)).toEqual([]);
  });

  it('an unmarked offer at a seat holding no scheduling succeeds unchanged', () => {
    const { drawId, structureId } = generate(drawType);
    scheduleSeat(drawId, scheduledSeat);
    const { method, payload } = byeOffer(drawId, structureId, quietSeat);

    const { result } = send(method, payload);
    expect(result.success).toEqual(true);
    expect(issuesOf(drawId)).toEqual([]);
  });
});
