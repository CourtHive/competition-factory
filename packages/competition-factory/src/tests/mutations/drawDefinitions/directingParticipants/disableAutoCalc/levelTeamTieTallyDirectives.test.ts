import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import tournamentSchema from '@Global/schema/tournament.schema.json';
import { validateTieFormat } from '@Validators/validateTieFormat';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import addFormats from 'ajv-formats';
import Ajv from 'ajv';

// constants
import { DOUBLES_MATCHUP, SINGLES_MATCHUP, TEAM_MATCHUP } from '@Constants/matchUpTypes';
import { COMPLETED, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import { INVALID_TIE_FORMAT } from '@Constants/errorConditionConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';

/**
 * A TEAM tie level on its `winCriteria` is decided by the tie format's own `winCriteria.tallyDirectives`: an ordered
 * list of tally measures read from the one tie, or `true` for the fixed order lines, sets, games, points won. The first
 * directive to separate the two sides names the winner. A tie the directives leave level has no winner and sends nobody
 * on, until a decision made outside the score is recorded for it (`score.overtime`: `decidedIn: 'EXTERNAL'`,
 * `decidedBy`).
 *
 * Every case is played both ways round: the winner is the side its results favour, never the side listed first.
 */
const LINES_WON = [{ attribute: 'tieMatchUpsWon' }];
const decision = { decidedIn: 'EXTERNAL', decidedBy: { method: 'OFFICIAL_DECISION' } };

// three singles lines, each one timed set whose points all count: the tie is decided by aggregate points
const timedFormat = (tallyDirectives: unknown, matchUpFormat = 'SET1A-S:T10'): any => ({
  winCriteria: { aggregateValue: true, ...(tallyDirectives === undefined ? {} : { tallyDirectives }) },
  collectionDefinitions: [
    {
      collectionId: 'singles',
      collectionName: 'Singles',
      matchUpType: SINGLES_MATCHUP,
      matchUpCount: 3,
      scoreValue: 1,
      matchUpFormat,
    },
  ],
});

// two singles lines worth 1 and a doubles line worth 2, decided by aggregate value: two singles level one doubles
const linesFormat = (tallyDirectives: unknown, matchUpFormat = 'SET3-S:6/TB7'): any => ({
  winCriteria: { aggregateValue: true, tallyDirectives },
  collectionDefinitions: [
    {
      collectionId: 'singles',
      collectionName: 'Singles',
      matchUpType: SINGLES_MATCHUP,
      matchUpCount: 2,
      matchUpValue: 1,
      matchUpFormat,
    },
    {
      collectionId: 'doubles',
      collectionName: 'Doubles',
      matchUpType: DOUBLES_MATCHUP,
      matchUpCount: 1,
      matchUpValue: 2,
      matchUpFormat,
    },
  ],
});

/** a timed line: the points of the side written first, then the other's; `swap` hands every result to the other side */
function timed(first: number, second: number, swap: boolean) {
  const [side1Score, side2Score] = swap ? [second, first] : [first, second];
  const winner = side1Score > side2Score ? 1 : 2;
  return {
    ...(side1Score === side2Score ? {} : { winningSide: winner }),
    score: { sets: [{ setNumber: 1, side1Score, side2Score }] },
    matchUpStatus: COMPLETED,
  };
}

/** a line of sets, written for the side that wins it; `swap` hands the result to the other side */
function sets(scoreString: string, winningSide: number, swap: boolean) {
  return mocksEngine.generateOutcomeFromScoreString({
    winningSide: swap ? 3 - winningSide : winningSide,
    matchUpStatus: COMPLETED,
    scoreString,
  }).outcome;
}

function startTie(tieFormat: any) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, drawType: SINGLE_ELIMINATION, eventType: TEAM_EVENT, tieFormat }],
    setState: true,
  });
  expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toEqual(true);
  return drawId;
}

function playLines(drawId: string, outcomes: any[]) {
  const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
  const tie = matchUps.find(
    (matchUp: any) =>
      matchUp.matchUpType === TEAM_MATCHUP &&
      matchUp.roundNumber === 1 &&
      matchUp.sides.every((side: any) => side.participantId),
  );
  // singles before doubles, each in the order its lines are numbered
  const lines = matchUps
    .filter(({ matchUpTieId }: any) => matchUpTieId === tie.matchUpId)
    .sort(
      (a: any, b: any) => b.collectionId.localeCompare(a.collectionId) || a.collectionPosition - b.collectionPosition,
    );
  expect(lines.length).toEqual(outcomes.length);
  lines.forEach((line: any, index: number) => {
    const result = tournamentEngine.setMatchUpStatus({ outcome: outcomes[index], matchUpId: line.matchUpId, drawId });
    expect(result.success).toEqual(true);
  });
  return readTie(drawId, tie.matchUpId);
}

function readTie(drawId: string, matchUpId: string) {
  const after = tournamentEngine.findMatchUp({ drawId, matchUpId, inContext: true }).matchUp;
  const final = tournamentEngine
    .allTournamentMatchUps({ inContext: true })
    .matchUps.find((matchUp: any) => matchUp.matchUpType === TEAM_MATCHUP && matchUp.roundNumber === 2);
  const advanced = final.sides.map((side: any) => side.participantId).filter(Boolean);
  return { after, advanced, drawId };
}

const play = (tieFormat: any, outcomes: any[]) => playLines(startTie(tieFormat), outcomes);

function expectWinner({ after, advanced }: any, winningSide: number) {
  expect(after).toMatchObject({ matchUpStatus: COMPLETED, winningSide });
  expect(advanced).toEqual([after.sides.find((side: any) => side.sideNumber === winningSide).participantId]);
}

function expectLevel({ after, advanced }: any) {
  expect(after.winningSide).toBeUndefined();
  expect(after.matchUpStatus).toEqual(IN_PROGRESS);
  expect(advanced).toEqual([]);
}

const BOTH_WAYS: [string, boolean][] = [
  ['as written', false],
  ['with every result handed to the other side', true],
];

describe('a level TEAM tie whose results mirror each other', () => {
  // a line each 11-10 and a line level: 31-31, the same lines, sets, games and points won by both sides
  const mirrored = (swap: boolean) => [timed(11, 10, swap), timed(10, 11, swap), timed(10, 10, swap)];

  it.each(BOTH_WAYS)('is level on every result, %s', (_, swap) => {
    const { after } = play(timedFormat(undefined), mirrored(swap));
    expect(after.score.sets[0]).toMatchObject({ side1Score: 31, side2Score: 31 });
    expect(after.tieMatchUps.map(({ winningSide }: any) => winningSide)).toEqual(
      swap ? [2, 1, undefined] : [1, 2, undefined],
    );
  });

  describe.each([
    ['the fixed order', true],
    ['lines won', LINES_WON],
    ['a measure that reads the whole tie, which has no winner', [{ attribute: 'matchUpsPct', idsFilter: false }]],
    ['every count', ['tieMatchUpsWon', 'setsWon', 'gamesWon', 'pointsWon'].map((attribute) => ({ attribute }))],
    ['no directives', []],
    ['no tallyDirectives', undefined],
  ])('under %s', (_, tallyDirectives) => {
    it.each(BOTH_WAYS)('names no winner and sends nobody on, %s', (_, swap) => {
      expectLevel(play(timedFormat(tallyDirectives), mirrored(swap)));
    });
  });

  it.each([1, 2])('takes side %s as the winner once the decision is recorded', (winningSide) => {
    const level = play(timedFormat(true), mirrored(false));
    const params = { matchUpId: level.after.matchUpId, drawId: level.drawId };
    let result: any = tournamentEngine.setMatchUpStatus({
      ...params,
      outcome: { matchUpStatus: COMPLETED, winningSide },
    });
    expect(result.error).toBeDefined();
    expectLevel(readTie(level.drawId, level.after.matchUpId));

    const outcome = { matchUpStatus: COMPLETED, winningSide, score: { overtime: decision } };
    result = tournamentEngine.setMatchUpStatus({ ...params, outcome });
    expect(result.success).toEqual(true);
    const decided = readTie(level.drawId, level.after.matchUpId);
    expectWinner(decided, winningSide);
    expect(decided.after.score.overtime.decidedBy).toEqual(decision.decidedBy);
  });
});

describe('a level TEAM tie one side takes by two lines to one', () => {
  // two lines 12-10 against one lost 6-10: 30-30. The line lost is the first, the second or the third played
  const twoToOne = (lost: number, swap: boolean) =>
    [0, 1, 2].map((line) => (line === lost ? timed(6, 10, swap) : timed(12, 10, swap)));

  describe.each([
    ['lines won', LINES_WON],
    ['the fixed order', true],
    ['lines won as a share of the lines played', [{ attribute: 'tieMatchUpsPct' }]],
  ])('under %s', (_, tallyDirectives) => {
    it.each([0, 1, 2])('goes to the side with two lines, whichever line it lost (line %s)', (lost) => {
      for (const [, swap] of BOTH_WAYS) {
        const tie = play(timedFormat(tallyDirectives), twoToOne(lost, swap));
        expect(tie.after.score.sets[0]).toMatchObject({ side1Score: 30, side2Score: 30 });
        expectWinner(tie, swap ? 2 : 1);
      }
    });
  });

  it.each(BOTH_WAYS)('stays level with no directives or with none that separates, %s', (_, swap) => {
    expectLevel(play(timedFormat([]), twoToOne(0, swap)));
    expectLevel(play(timedFormat([{ attribute: 'matchUpsPct' }]), twoToOne(0, swap)));
    expectLevel(play(timedFormat(undefined), twoToOne(0, swap)));
  });

  it.each(BOTH_WAYS)('goes to the side with one line when lines won is reversed, %s', (_, swap) => {
    const tie = play(timedFormat([{ attribute: 'tieMatchUpsWon', reversed: true }]), twoToOne(1, swap));
    expectWinner(tie, swap ? 1 : 2);
  });
});

describe('the fixed order for a level TEAM tie', () => {
  it.each(BOTH_WAYS)('reads lines won first, %s', (_, swap) => {
    // two singles against the doubles: 2-2 in value, two lines to one, and the doubles side won more games
    const outcomes = [sets('7-5 7-5', 1, swap), sets('7-5 7-5', 1, swap), sets('6-0 6-0', 2, swap)];
    const tie = play(linesFormat(true), outcomes);
    expect(tie.after.score.sets[0]).toMatchObject({ side1Score: 2, side2Score: 2 });
    expectWinner(tie, swap ? 2 : 1);
  });

  it.each(BOTH_WAYS)('reads sets won when lines are level, %s', (_, swap) => {
    // a singles line each, and no doubles result that counts for either side: 1-1, two sets to nil against two to one
    const format = linesFormat(true);
    format.collectionDefinitions = format.collectionDefinitions.slice(0, 1);
    const tie = play(format, [sets('6-4 6-4', 1, swap), sets('6-4 4-6 6-4', 2, swap)]);
    expect(tie.after.score.sets[0]).toMatchObject({ side1Score: 1, side2Score: 1 });
    // sets: the side written first 2 + 1, the other 2
    expectWinner(tie, swap ? 2 : 1);
  });

  it.each(BOTH_WAYS)('reads games won when lines and sets are level, %s', (_, swap) => {
    const format = linesFormat(true);
    format.collectionDefinitions = format.collectionDefinitions.slice(0, 1);
    // a line each in two sets: games 12 + 6 against 12 + 0
    const tie = play(format, [sets('6-3 6-3', 1, swap), sets('6-0 6-0', 2, swap)]);
    expectWinner(tie, swap ? 1 : 2);
  });

  it.each(BOTH_WAYS)('reads points won when lines, sets and games are level, %s', (_, swap) => {
    const format = linesFormat(true, 'SET3XA-S:T10P');
    format.collectionDefinitions = format.collectionDefinitions.slice(0, 1);
    // a line each, three timed sets counted in points: 11 + 5 against 9 + 10
    const line = (scores: number[][], winner: number) => ({
      score: {
        sets: scores.map(([first, second], index) => ({
          side1Score: swap ? second : first,
          side2Score: swap ? first : second,
          setNumber: index + 1,
        })),
      },
      winningSide: swap ? 3 - winner : winner,
      matchUpStatus: COMPLETED,
    });
    const first = line(
      [
        [5, 3],
        [3, 3],
        [3, 3],
      ],
      1,
    );
    const second = line(
      [
        [2, 4],
        [2, 3],
        [1, 3],
      ],
      2,
    );
    const tie = play(format, [first, second]);
    expect(tie.after.score.sets[0]).toMatchObject({ side1Score: 1, side2Score: 1 });
    expectWinner(tie, swap ? 1 : 2);
  });

  it.each(BOTH_WAYS)('leaves a tie level in all four level, %s', (_, swap) => {
    const format = linesFormat(true);
    format.collectionDefinitions = format.collectionDefinitions.slice(0, 1);
    expectLevel(play(format, [sets('6-3 6-3', 1, swap), sets('6-3 6-3', 2, swap)]));
  });
});

describe('the directives a tie format lists are applied in the order listed', () => {
  // two singles against the doubles, level at 2-2: lines favour the singles side, games (28 to 32) the doubles side
  const outcomes = (swap: boolean) => [sets('7-5 7-5', 1, swap), sets('7-5 7-5', 1, swap), sets('6-0 6-0', 2, swap)];

  it.each(BOTH_WAYS)('lines before games, and games before lines, %s', (_, swap) => {
    const linesFirst = [{ attribute: 'tieMatchUpsWon' }, { attribute: 'gamesWon' }];
    expectWinner(play(linesFormat(linesFirst), outcomes(swap)), swap ? 2 : 1);
    expectWinner(play(linesFormat(linesFirst.slice().reverse()), outcomes(swap)), swap ? 1 : 2);
  });

  it.each(BOTH_WAYS)('a directive that separates nobody passes to the next, %s', (_, swap) => {
    // the tie itself has no winner, so both sides read 0; games then favour the doubles side
    const directives = [{ attribute: 'matchUpsPct' }, { attribute: 'gamesPct' }, { attribute: 'tieMatchUpsWon' }];
    expectWinner(play(linesFormat(directives), outcomes(swap)), swap ? 1 : 2);
  });

  it.each(BOTH_WAYS)('singles and doubles lines are measures of their own, %s', (_, swap) => {
    expectWinner(play(linesFormat([{ attribute: 'tieSinglesWon' }]), outcomes(swap)), swap ? 2 : 1);
    expectWinner(play(linesFormat([{ attribute: 'tieDoublesWon' }]), outcomes(swap)), swap ? 1 : 2);
  });
});

describe('tallyDirectives are checked where a tie format is saved', () => {
  const saved = (tallyDirectives: unknown) =>
    validateTieFormat({ tieFormat: timedFormat(tallyDirectives), enforceValues: true });

  it.each([
    ['true', true],
    ['no directives', []],
    ['a measure', [{ attribute: 'tieMatchUpsWon' }]],
    ['a reversed measure', [{ attribute: 'gamesLost', reversed: true }]],
    ['a ratio and what nothing lost means', [{ attribute: 'gamesRatio', zeroDivision: 'ZERO' }]],
    ['idsFilter: false', [{ attribute: 'setsPct', idsFilter: false }]],
  ])('accepts %s', (_, tallyDirectives) => {
    expect(saved(tallyDirectives)).toMatchObject({ valid: true, errors: [] });
  });

  it.each([
    ['false', false, 'must be true or an array'],
    ['a string', 'tieMatchUpsWon', 'must be true or an array'],
    ['an entry that is not an object', ['tieMatchUpsWon'], 'must be an object with a string attribute'],
    ['an entry with no attribute', [{ reversed: true }], 'must be an object with a string attribute'],
    ['an attribute that is not a string', [{ attribute: 1 }], 'must be an object with a string attribute'],
    ['an unknown attribute', [{ attribute: 'linesWon' }], 'unknown attribute linesWon'],
    ['idsFilter', [{ attribute: 'setsPct', idsFilter: true }], 'idsFilter applies only to a group'],
    ['maxParticipants', [{ attribute: 'setsPct', maxParticipants: 2 }], 'maxParticipants applies only to a group'],
    ['minParticipants', [{ attribute: 'setsPct', minParticipants: 3 }], 'minParticipants applies only to a group'],
    ['groupTotals', [{ attribute: 'setsPct', groupTotals: true }], 'groupTotals applies only to a group'],
    ['when', [{ attribute: 'setsPct', when: { phase: 'FINAL' } }], 'when applies only to a group'],
    ['head-to-head', [{ attribute: 'headToHead' }], 'headToHead cannot be read from one tie'],
    ['an external value', [{ attribute: 'external', externalKey: 'rank' }], 'external cannot be read from one tie'],
    ['a measure of the whole table', [{ attribute: 'buchholz' }], 'buchholz cannot be read from one tie'],
    ['a measure of a tied set', [{ attribute: 'commonOpponents' }], 'commonOpponents cannot be read from one tie'],
    ['standings points', [{ attribute: 'standingsPoints' }], 'standingsPoints cannot be read from one tie'],
    ['an unknown zeroDivision', [{ attribute: 'gamesRatio', zeroDivision: 'NONE' }], 'zeroDivision must be one of'],
  ])('refuses %s', (_, tallyDirectives, message) => {
    const result: any = saved(tallyDirectives);
    expect(result.error).toEqual(INVALID_TIE_FORMAT);
    expect(result.context.errors.join('; ')).toContain(message);
  });

  it('names every refused entry by its place in the list', () => {
    const result: any = saved([
      { attribute: 'setsWon' },
      { attribute: 'setsPct', idsFilter: true },
      { attribute: 'x' },
    ]);
    expect(result.context.errors).toEqual([
      'winCriteria.tallyDirectives[1]: idsFilter applies only to a group of more than two',
      'winCriteria.tallyDirectives[2]: unknown attribute x',
    ]);
  });

  it('refuses a draw generated with a directive one tie cannot be read by', () => {
    const result: any = mocksEngine.generateTournamentRecord({
      drawProfiles: [
        { drawSize: 4, eventType: TEAM_EVENT, tieFormat: timedFormat([{ attribute: 'setsPct', idsFilter: true }]) },
      ],
    });
    expect(result.error).toEqual(INVALID_TIE_FORMAT);
  });
});

describe('a stored tie format is scored as it stands', () => {
  it.each([
    ['a value that only switches the tally on', 'yes'],
    ['a directive scoped to the tied', [{ attribute: 'tieMatchUpsWon', idsFilter: true }]],
    ['an entry that names no attribute among the directives', [{}, 'setsWon', null, { attribute: 'tieMatchUpsWon' }]],
    ['an attribute no tally knows, then one it does', [{ attribute: 'linesWon' }, { attribute: 'tieMatchUpsWon' }]],
  ])('reads %s without refusing', (_, stored) => {
    // not refused when it is read to score a tie: only where a tie format is saved
    expect(validateTieFormat({ tieFormat: timedFormat(stored) }).valid).toEqual(true);

    const drawId = startTie(timedFormat(true));
    const { tournamentRecord } = tournamentEngine.getTournament();
    const text = JSON.stringify(tournamentRecord);
    expect(text).toContain('"tallyDirectives":true');
    const edited = JSON.parse(text.replaceAll('"tallyDirectives":true', `"tallyDirectives":${JSON.stringify(stored)}`));
    expect(tournamentEngine.setState(edited).success).toEqual(true);
    for (const [, swap] of BOTH_WAYS.slice(0, 1)) {
      expectWinner(playLines(drawId, [timed(12, 10, swap), timed(6, 10, swap), timed(12, 10, swap)]), 1);
    }
  });

  it('leaves the tie level when nothing stored can be read', () => {
    const drawId = startTie(timedFormat(true));
    const text = JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
    const edited = JSON.parse(
      text.replaceAll('"tallyDirectives":true', '"tallyDirectives":[{"attribute":"linesWon"}]'),
    );
    expect(tournamentEngine.setState(edited).success).toEqual(true);
    expectLevel(playLines(drawId, [timed(12, 10, false), timed(6, 10, false), timed(12, 10, false)]));
  });
});

describe('the record schema', () => {
  const ajv = new Ajv({ allowUnionTypes: true, allErrors: true });
  ajv.addFormat('date-time', (dateTime: any) => !Number.isNaN(Date.parse(dateTime)));
  addFormats(ajv);
  const validate = ajv.compile({ $ref: '#/definitions/WinCriteria', definitions: tournamentSchema.definitions });

  it.each([
    ['true', true],
    ['directives', [{ attribute: 'tieMatchUpsWon' }, { attribute: 'gamesLost', reversed: true }]],
    ['a ratio and what nothing lost means', [{ attribute: 'gamesRatio', zeroDivision: 'ZERO' }]],
    ['idsFilter: false', [{ attribute: 'setsPct', idsFilter: false }]],
    ['no directives', []],
  ])('accepts tallyDirectives: %s', (_, tallyDirectives) => {
    const valid = validate({ valueGoal: 3, tallyDirectives });
    expect({ valid, errors: ajv.errorsText(validate.errors) }).toEqual({ valid: true, errors: 'No errors' });
  });

  it.each([
    ['false', false],
    ['a directive with no attribute', [{ reversed: true }]],
    ['an attribute that is not a string', [{ attribute: 1 }]],
    ['an entry that is not an object', ['tieMatchUpsWon']],
    ['a directive field the type does not declare', [{ attribute: 'setsWon', maxParticipants: 2 }]],
    ['a string', 'tieMatchUpsWon'],
  ])('refuses tallyDirectives: %s', (_, tallyDirectives) => {
    expect(validate({ valueGoal: 3, tallyDirectives })).toEqual(false);
  });
});
