import { getStructureDrawPositionProfiles } from '@Query/structure/getStructureDrawPositionProfiles';
import { deleteNotices, getTournamentRecords, setSubscriptions } from '@Global/state/globalState';
import { getInvariantViolations } from '@Tests/testHarness/exitPropagation/invariants';
import { canonicalJson } from '@Tools/canonicalJson';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { FIRST_MATCH_LOSER_CONSOLATION, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { REMOVE_SEED, SEED_CASCADE, SEED_VALUE } from '@Constants/positionActionConstants';
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { DRAW_POSITION_ACTIVE } from '@Constants/errorConditionConstants';
import { topicConstants } from '@Constants/topicConstants';

/**
 * AN EXIT RECORDED AGAINST ONE PARTICIPANT DOES NOT STOP SEEDING ACROSS THE STRUCTURE (found by randomized testing).
 *
 * A WALKOVER or DEFAULTED recorded against a participant makes their seat active, including while the exit still waits
 * for its opponent (`aSeatAnExitWasRecordedAgainstIsActive`). The seeding actions and the seed withdrawal cascade are
 * open until play begins in the structure, and they read that from the structure's active seats: so one early exit
 * removed SEED_VALUE, REMOVE_SEED and SEED_CASCADE at every seat, and `seedWithdrawalCascade` refused at every seed.
 * Play is now read from the seats that have played, and the exit stops only what would change its own seat.
 *
 * The cascade is refused, and not offered, when the withdrawn seat or any seat a seed moves up from holds a recorded
 * exit: moving another seed onto that seat would hand them the exit (before the active seat existed, cascading the
 * exiting seed 1 moved seed 2 onto its seat and seed 2 inherited the walkover). Everywhere else every offered seeding
 * action succeeds and the exit stays against the participant it was recorded against.
 */

const drawId = 'd';
const qualifyingProfiles = [{ roundTarget: 1, structureProfiles: [{ drawSize: 4, qualifyingPositions: 2 }] }];
const SEEDING = new Set<string>([SEED_VALUE, REMOVE_SEED, SEED_CASCADE]);

type Fixture = {
  label: string;
  drawProfile: any;
  nonRandom: number;
  exitStatus: string;
  /** the seed the exit is recorded against */
  exitSeed: number;
  /** the seeds whose cascade would change the exited seat */
  refusedSeeds: number[];
  /** how many of those the draw offered a cascade at before the exit */
  offersWithdrawn: number;
  /** cascades still offered with the exit standing */
  cascadesOffered: number;
};

const SE16 = { drawType: SINGLE_ELIMINATION, drawSize: 16, participantsCount: 12, seedsCount: 4 };
const FMLC16 = { drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 16, participantsCount: 12, seedsCount: 4 };
const QUALIFIED_SE16 = { ...SE16, participantsCount: 14, qualifyingProfiles };

const FIXTURES: Fixture[] = [
  {
    label: 'SE 16, a walkover against seed 1 waiting for its opponent',
    drawProfile: SE16,
    nonRandom: 12,
    exitStatus: WALKOVER,
    exitSeed: 1,
    refusedSeeds: [1],
    offersWithdrawn: 1,
    cascadesOffered: 1,
  },
  {
    label: 'SE 16, a default against seed 3 waiting for its opponent',
    drawProfile: SE16,
    nonRandom: 12,
    exitStatus: DEFAULTED,
    exitSeed: 3,
    refusedSeeds: [1, 2, 3],
    offersWithdrawn: 2,
    cascadesOffered: 0,
  },
  {
    label: 'FMLC 16, a walkover against seed 1 waiting for its opponent',
    drawProfile: FMLC16,
    nonRandom: 14,
    exitStatus: WALKOVER,
    exitSeed: 1,
    refusedSeeds: [1],
    offersWithdrawn: 1,
    cascadesOffered: 1,
  },
  {
    label: 'FMLC 16, a walkover against seed 3 waiting for its opponent',
    drawProfile: FMLC16,
    nonRandom: 14,
    exitStatus: WALKOVER,
    exitSeed: 3,
    refusedSeeds: [1, 2, 3],
    offersWithdrawn: 2,
    cascadesOffered: 0,
  },
  {
    label: 'qualifying-linked SE 16, a walkover against seed 4 awarded to an unfilled qualifier seat',
    drawProfile: QUALIFIED_SE16,
    nonRandom: 7,
    exitStatus: WALKOVER,
    exitSeed: 4,
    refusedSeeds: [4],
    offersWithdrawn: 0,
    cascadesOffered: 2,
  },
];

const drawMatchUps = () => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const record = () => Object.values(getTournamentRecords())[0] as any;
const drawDefinition = () => record().events[0].drawDefinitions[0];
const main = () =>
  drawDefinition().structures.find((structure: any) => structure.stage === 'MAIN' && structure.stageSequence === 1);
const seatOf = (participantId: string) =>
  main().positionAssignments.find((assignment: any) => assignment.participantId === participantId)?.drawPosition;
const seedSeat = (seedNumber: number) =>
  seatOf(main().seedAssignments.find((seed: any) => seed.seedNumber === seedNumber).participantId);

function issues(): string[] {
  const inconsistencies: any = tournamentEngine.getStructureInconsistencies({ drawId });
  return [
    ...(inconsistencies.inconsistencies ?? []).map((issue: any) => issue.issueType),
    ...getInvariantViolations({ matchUps: drawMatchUps(), drawDefinition: drawDefinition() }).map(
      (issue) => issue.rule,
    ),
  ];
}

function generate({ drawProfile, nonRandom }: Fixture) {
  setSubscriptions({ subscriptions: {} });
  const result: any = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawId, automated: true, ...drawProfile }],
    startDate: '2026-04-01',
    endDate: '2026-04-07',
    setState: true,
    nonRandom,
  });
  expect(result.drawIds).toEqual([drawId]);
  // every qualifying matchUp decided, so the qualifiers are known but not yet placed
  for (const matchUp of drawMatchUps().filter((matchUp: any) => matchUp.stage === 'QUALIFYING')) {
    const scored: any = tournamentEngine.setMatchUpStatus({
      matchUpId: matchUp.matchUpId,
      outcome: { winningSide: 1 },
      drawId,
    });
    expect(scored.success).toEqual(true);
  }
}

/** records the fixture's exit against its seed, in the matchUp where they wait alone; returns who and where */
function recordExit({ exitSeed, exitStatus }: Fixture) {
  const participantId = main().seedAssignments.find((seed: any) => seed.seedNumber === exitSeed).participantId;
  const matchUp = drawMatchUps().find(
    (matchUp: any) =>
      matchUp.structureId === main().structureId &&
      matchUp.matchUpStatus === TO_BE_PLAYED &&
      matchUp.sides?.some((side: any) => side.participantId === participantId) &&
      matchUp.sides.filter((side: any) => side.participantId).length === 1,
  );
  expect(matchUp).toBeDefined();
  const exitingSide = matchUp.sides.find((side: any) => side.participantId === participantId).sideNumber;
  const result: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: exitStatus, winningSide: 3 - exitingSide },
    matchUpId: matchUp.matchUpId,
    drawId,
  });
  expect(result.success).toEqual(true);
  return { participantId, matchUpId: matchUp.matchUpId, drawPosition: seatOf(participantId) };
}

/** the exit still stands, against the participant it was recorded against */
function exitStands(exit: { participantId: string; matchUpId: string }, exitStatus: string) {
  const matchUp = drawMatchUps().find((matchUp: any) => matchUp.matchUpId === exit.matchUpId);
  const side = matchUp.sides.find((side: any) => side.participantId === exit.participantId);
  return matchUp.matchUpStatus === exitStatus && !!side && side.sideNumber !== matchUp.winningSide;
}

function seatsOfParticipants(): number[] {
  return main()
    .positionAssignments.filter((assignment: any) => assignment.participantId)
    .map((assignment: any) => assignment.drawPosition);
}

function seedingOffered(drawPosition: number): any[] {
  const result: any = tournamentEngine.positionActions({ structureId: main().structureId, drawPosition, drawId });
  expect(result.error).toBeUndefined();
  return (result.validActions ?? []).filter((action: any) => SEEDING.has(action.type));
}

const types = (actions: any[]) => actions.map((action: any) => action.type).sort((a, b) => a.localeCompare(b));

function prepare(fixture: Fixture) {
  generate(fixture);
  const control = Object.fromEntries(seatsOfParticipants().map((seat) => [seat, types(seedingOffered(seat))]));
  const exit = recordExit(fixture);
  expect(issues()).toEqual([]);
  const profile: any = getStructureDrawPositionProfiles({
    structureId: main().structureId,
    drawDefinition: drawDefinition(),
  });
  // the exit makes its own seat active, and play has not begun
  expect(profile.exitedDrawPositions).toEqual([exit.drawPosition]);
  expect(profile.activeDrawPositions).toEqual([exit.drawPosition]);
  expect(profile.playedDrawPositions).toEqual([]);
  const refusedSeats = fixture.refusedSeeds.map(seedSeat);
  return { control, exit, refusedSeats, snapshot: structuredClone(record()) };
}

it.each(FIXTURES)('$label: seeding stays open at every other seat', (fixture) => {
  const { control, refusedSeats } = prepare(fixture);
  let cascadesOffered = 0;
  for (const seat of seatsOfParticipants()) {
    const expected = control[seat].filter((type: string) => type !== SEED_CASCADE || !refusedSeats.includes(seat));
    const offered = types(seedingOffered(seat));
    expect(offered, `drawPosition ${seat}`).toEqual(expected);
    cascadesOffered += offered.filter((type: string) => type === SEED_CASCADE).length;
  }
  // the comparison is not vacuous: the draw offers seeding, the exit withdraws cascades it offered, others survive
  expect(Object.values(control).flat()).toContain(SEED_VALUE);
  const withdrawn = refusedSeats.filter((seat) => control[seat].includes(SEED_CASCADE));
  expect(withdrawn.length).toEqual(fixture.offersWithdrawn);
  expect(cascadesOffered).toEqual(fixture.cascadesOffered);
});

it.each(FIXTURES)('$label: every offered seeding action, sent unchanged, succeeds', (fixture) => {
  const { exit, snapshot } = prepare(fixture);
  let sent = 0;
  for (const seat of seatsOfParticipants()) {
    tournamentEngine.setState(structuredClone(snapshot));
    const offered = seedingOffered(seat);
    const seeded = main().seedAssignments.some(
      (seed: any) => seed.participantId && seatOf(seed.participantId) === seat,
    );
    for (const action of offered) {
      // REMOVE_SEED is offered at a seat whose participant holds no seed, where its writer refuses (NOT_FOUND):
      // a separate offer fix, unrelated to the exit
      if (action.type === REMOVE_SEED && !seeded) continue;
      tournamentEngine.setState(structuredClone(snapshot));
      const result: any = tournamentEngine[action.method](action.payload);
      const label = `${action.type} at drawPosition ${seat}`;
      expect(result.error, label).toBeUndefined();
      expect(issues(), label).toEqual([]);
      expect(exitStands(exit, fixture.exitStatus), label).toEqual(true);
      sent += 1;
    }
  }
  expect(sent).toBeGreaterThan(0);
});

it.each(FIXTURES)('$label: a cascade that would change the exited seat is refused', (fixture) => {
  const { refusedSeats, exit } = prepare(fixture);
  // the exiting seed's own cascade is among the refusals
  expect(refusedSeats).toContain(exit.drawPosition);
  for (const seat of refusedSeats) {
    expect(types(seedingOffered(seat))).not.toContain(SEED_CASCADE);

    const before = canonicalJson(record());
    deleteNotices();
    const notices: string[] = [];
    const topics = Object.values(topicConstants) as string[];
    setSubscriptions({
      subscriptions: Object.fromEntries(
        topics.map((topic) => [topic, (payloads: any[]) => payloads.forEach(() => notices.push(topic))]),
      ),
    });
    const result: any = tournamentEngine.seedWithdrawalCascade({
      structureId: main().structureId,
      drawPosition: seat,
      drawId,
    });
    setSubscriptions({ subscriptions: {} });
    expect(result.error?.code, `drawPosition ${seat}`).toEqual(DRAW_POSITION_ACTIVE.code);
    expect(result.context?.drawPositions).toEqual([exit.drawPosition]);
    expect(canonicalJson(record()) === before).toEqual(true);
    expect(notices).toEqual([]);
  }
  expect(issues()).toEqual([]);
});

it('once the exit is cleared, the cascade at the exiting seed is offered and succeeds', () => {
  const [fixture] = FIXTURES;
  const { exit } = prepare(fixture);
  const cleared: any = tournamentEngine.setMatchUpStatus({
    outcome: { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } },
    matchUpId: exit.matchUpId,
    drawId,
  });
  expect(cleared.success).toEqual(true);
  const cascade = seedingOffered(exit.drawPosition).find((action: any) => action.type === SEED_CASCADE);
  expect(cascade).toBeDefined();
  const result: any = tournamentEngine[cascade.method](cascade.payload);
  expect(result.success).toEqual(true);
  expect(issues()).toEqual([]);
});
