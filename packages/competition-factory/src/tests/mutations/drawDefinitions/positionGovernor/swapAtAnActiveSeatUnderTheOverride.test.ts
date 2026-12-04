import { getStructureDrawPositionProfiles } from '@Query/structure/getStructureDrawPositionProfiles';
import { deleteNotices, getTournamentRecords, setSubscriptions } from '@Global/state/globalState';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { canonicalJson } from '@Tools/canonicalJson';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and fixtures
import { FIRST_MATCH_LOSER_CONSOLATION, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_POSITION_ACTIONS_DEFAULT } from '@Fixtures/policies/POLICY_POSITION_ACTIONS_DEFAULT';
import { POLICY_TYPE_POSITION_ACTIONS } from '@Constants/policyConstants';
import { COMPLETED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { SWAP_PARTICIPANTS } from '@Constants/positionActionConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * SWAP AT A SEAT WITH A RESULT IS OFFERED ONLY UNDER `activePositionOverrides`, AND THEN SUCCEEDS.
 *
 * A seat whose participant has a result (a played match, or a WALKOVER or DEFAULTED recorded against them) is active,
 * and by default `positionActions` offers no SWAP there. `activePositionOverrides` was documented as able to enable
 * SWAP at such a seat, to correct a misplaced player after play has started, but it was read only for the seeding
 * actions. Under the override SWAP is now offered there, between seats that each hold a participant and that the
 * writer accepts. The swap exchanges who stands at the two seats and the results stay with the seats, so the moved
 * participants take them over; the draw stays consistent.
 */

const drawId = 'd';
const OVERRIDE = {
  [POLICY_TYPE_POSITION_ACTIONS]: {
    ...POLICY_POSITION_ACTIONS_DEFAULT[POLICY_TYPE_POSITION_ACTIONS],
    activePositionOverrides: [SWAP_PARTICIPANTS],
  },
};

type Result = { roundNumber: number; roundPosition: number; outcome: any };
type Fixture = { label: string; drawProfile: any; nonRandom: number; results: Result[] };

const PLAYED = {
  winningSide: 1,
  matchUpStatus: COMPLETED,
  score: { scoreStringSide1: '6-1 6-1', scoreStringSide2: '1-6 1-6' },
};

const FIXTURES: Fixture[] = [
  {
    label: 'SE 16 with played results and a walkover',
    drawProfile: { drawType: SINGLE_ELIMINATION, drawSize: 16, participantsCount: 16 },
    nonRandom: 31,
    results: [
      { roundNumber: 1, roundPosition: 1, outcome: PLAYED },
      { roundNumber: 1, roundPosition: 2, outcome: { matchUpStatus: WALKOVER, winningSide: 2 } },
      { roundNumber: 2, roundPosition: 1, outcome: PLAYED },
      { roundNumber: 1, roundPosition: 5, outcome: PLAYED },
    ],
  },
  {
    label: 'SE 8 with a walkover waiting for its opponent',
    drawProfile: { drawType: SINGLE_ELIMINATION, drawSize: 8, participantsCount: 5 },
    nonRandom: 11,
    results: [{ roundNumber: 2, roundPosition: 1, outcome: { matchUpStatus: WALKOVER, winningSide: 2 } }],
  },
  {
    label: 'FMLC 16 with losers sent to the consolation',
    drawProfile: { drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 16, participantsCount: 16 },
    nonRandom: 32,
    results: [
      { roundNumber: 1, roundPosition: 1, outcome: PLAYED },
      { roundNumber: 1, roundPosition: 3, outcome: PLAYED },
    ],
  },
];

const drawMatchUps = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const record = () => Object.values(getTournamentRecords())[0] as any;
const drawDefinition = () => record().events[0].drawDefinitions[0];
const main = () =>
  drawDefinition().structures.find((structure: any) => structure.stage === 'MAIN' && structure.stageSequence === 1);

function issues(): string[] {
  const inconsistencies: any = tournamentEngine.getStructureInconsistencies({ drawId });
  return [
    ...(inconsistencies.inconsistencies ?? []).map((issue: any) => issue.issueType),
    ...getInvariantViolations({ matchUps: drawMatchUps(), drawDefinition: drawDefinition() }).map(
      (issue) => issue.rule,
    ),
  ];
}

function prepare({ drawProfile, nonRandom, results }: Fixture) {
  setSubscriptions({ subscriptions: {} });
  const generated: any = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, automated: true, ...drawProfile }],
    startDate: '2026-04-01',
    endDate: '2026-04-07',
    setState: true,
    nonRandom,
  });
  expect(generated.drawIds).toEqual([drawId]);
  for (const { roundNumber, roundPosition, outcome } of results) {
    const matchUp = drawMatchUps().find(
      (matchUp: any) =>
        matchUp.structureId === main().structureId &&
        matchUp.roundNumber === roundNumber &&
        matchUp.roundPosition === roundPosition,
    );
    const result: any = tournamentEngine.setMatchUpStatus({ matchUpId: matchUp.matchUpId, outcome, drawId });
    expect(result.success, `${roundNumber}|${roundPosition}`).toEqual(true);
  }
  expect(issues()).toEqual([]);
  const profile: any = getStructureDrawPositionProfiles({
    structureId: main().structureId,
    drawDefinition: drawDefinition(),
  });
  expect(profile.activeDrawPositions.length).toBeGreaterThan(0);
  return { active: profile.activeDrawPositions as number[], snapshot: structuredClone(record()) };
}

function swapOffered(drawPosition: number, policyDefinitions?: any) {
  const result: any = tournamentEngine.positionActions({
    structureId: main().structureId,
    policyDefinitions,
    drawPosition,
    drawId,
  });
  expect(result.error).toBeUndefined();
  return result.validActions?.find((action: any) => action.type === SWAP_PARTICIPANTS);
}

const seats = () =>
  main()
    .positionAssignments.filter((assignment: any) => assignment.participantId || assignment.bye)
    .map((assignment: any) => assignment.drawPosition);
const occupant = (drawPosition: number) =>
  main().positionAssignments.find((assignment: any) => assignment.drawPosition === drawPosition)?.participantId;

/** the results of the structure's matchUps by drawPosition: who stood at each seat, and what was recorded */
function resultsBySeat() {
  return drawMatchUps()
    .filter((matchUp: any) => matchUp.structureId === main().structureId && matchUp.matchUpStatus !== 'BYE')
    .map((matchUp: any) => ({
      matchUpId: matchUp.matchUpId,
      result: [matchUp.matchUpStatus, matchUp.winningSide, matchUp.score?.scoreStringSide1 ?? ''],
      seats: Object.fromEntries(
        (matchUp.sides ?? [])
          .filter((side: any) => side.drawPosition)
          .map((side: any) => [side.drawPosition, side.participantId]),
      ),
    }));
}

it.each(FIXTURES)('$label: without the override, SWAP is not offered at a seat with a result', (fixture) => {
  const { active } = prepare(fixture);
  for (const seat of seats()) {
    const swap = swapOffered(seat);
    if (active.includes(seat)) {
      expect(swap, `drawPosition ${seat}`).toBeUndefined();
    } else {
      const targets = (swap?.availableAssignments ?? []).map((assignment: any) => assignment.drawPosition);
      expect(
        targets.filter((target: number) => active.includes(target)),
        `drawPosition ${seat}`,
      ).toEqual([]);
    }
  }
});

it.each(FIXTURES)(
  '$label: under the override, every offered swap succeeds and moves results with the seats',
  (fixture) => {
    const { active, snapshot } = prepare(fixture);
    let activeSwaps = 0;
    for (const seat of seats()) {
      tournamentEngine.setState(structuredClone(snapshot));
      const swap = swapOffered(seat, OVERRIDE);
      for (const { drawPosition: target } of swap?.availableAssignments ?? []) {
        tournamentEngine.setState(structuredClone(snapshot));
        const label = `swap ${seat} with ${target}`;
        const [before, moved] = [resultsBySeat(), { [seat]: occupant(target), [target]: occupant(seat) }];
        const result: any = tournamentEngine[swap.method]({ ...swap.payload, drawPositions: [seat, target] });
        expect(result.error, label).toBeUndefined();
        expect(issues(), label).toEqual([]);
        if (!active.includes(seat) && !active.includes(target)) continue;
        activeSwaps += 1;
        // each result stays where it was recorded, and the participant moved onto its seat holds it now
        const after = Object.fromEntries(resultsBySeat().map((matchUp: any) => [matchUp.matchUpId, matchUp]));
        for (const matchUp of before.filter((matchUp: any) => seat in matchUp.seats || target in matchUp.seats)) {
          expect(after[matchUp.matchUpId].result, label).toEqual(matchUp.result);
          for (const position of [seat, target].filter((position) => position in matchUp.seats)) {
            expect(after[matchUp.matchUpId].seats[position], label).toEqual(moved[position]);
          }
        }
      }
    }
    expect(activeSwaps).toBeGreaterThan(0);
  },
);

it('under the override, a seat with a result is offered for a swap with a participant only, and a BYE swap is refused', () => {
  const fixture = FIXTURES[1];
  const { active } = prepare(fixture);
  const [exited] = active;
  const swap = swapOffered(exited, OVERRIDE);
  expect(swap).toBeDefined();
  const targets = swap.availableAssignments;
  expect(targets.length).toBeGreaterThan(0);
  expect(targets.every((assignment: any) => assignment.participantId)).toEqual(true);

  const bye = main().positionAssignments.find((assignment: any) => assignment.bye).drawPosition;
  expect(targets.map((assignment: any) => assignment.drawPosition)).not.toContain(bye);
  const before = canonicalJson(record());
  deleteNotices();
  const notices: string[] = [];
  const topics = Object.values(topicConstants) as string[];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      topics.map((topic) => [topic, (payloads: any[]) => payloads.forEach(() => notices.push(topic))]),
    ),
  });
  const result: any = tournamentEngine.swapDrawPositionAssignments({
    structureId: main().structureId,
    drawPositions: [exited, bye],
    drawId,
  });
  setSubscriptions({ subscriptions: {} });
  expect(result.error).toBeDefined();
  expect(canonicalJson(record()) === before).toEqual(true);
  expect(notices).toEqual([]);
});
