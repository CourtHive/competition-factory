import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { captureReturn } from '@Tests/testHarness/outcome/returnParity';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { findTarget, TOPICS } from '@Tests/testHarness/outcome/directionFixtures';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { expectBlockedClear, frozenInstant, snapshot, stored } from './clearRecord';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonicalJson } from '@Tools/canonicalJson';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import {
  BYE,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  DEFAULTED,
  RETIRED,
  WALKOVER,
  TO_BE_PLAYED,
} from '@Constants/matchUpStatusConstants';
import {
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  DOUBLE_ELIMINATION,
  COMPASS,
  OLYMPIC,
  VOLUNTARY_CONSOLATION,
  SINGLE_ELIMINATION,
  PLAYOFF,
} from '@Constants/drawDefinitionConstants';
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import { DIRECT_ACCEPTANCE } from '@Constants/entryStatusConstants';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';
import type { DrawTypeUnion } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

const drawId = 'd';
const clear: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };
const win = { winningSide: 2 } as const;
const retired = { matchUpStatus: RETIRED, winningSide: 2 } as const;
const both = { matchUpStatus: DOUBLE_DEFAULT } as const;
const out = { matchUpStatus: DOUBLE_WALKOVER } as const;

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

type Setup = {
  drawType?: DrawTypeUnion;
  participantsCount?: number;
  nonRandom?: number;
  attach?: 'playoffs' | 'consolation';
};

function start(
  eventType: string,
  drawSize: number,
  { drawType = SINGLE_ELIMINATION, participantsCount = drawSize, nonRandom = 71, attach }: Setup = {},
) {
  const voluntary = attach === 'consolation';
  setClock(frozenInstant);
  const drawProfiles = [
    { drawId, eventType, drawSize, drawType, participantsCount, ...(voluntary && { voluntaryConsolation: {} }) },
  ];
  expect(
    mocks.generateTournamentRecord({ drawProfiles, nonRandom, setState: true, completeAllMatchUps: !!attach }).success,
  ).toBe(true);
  if (voluntary) {
    const { eligibleParticipants } = engine.getEligibleVoluntaryConsolationParticipants({ drawId, matchUpsLimit: 1 });
    const participantIds = eligibleParticipants.map(({ participantId }: { participantId: string }) => participantId);
    expect(
      engine.addDrawEntries({
        drawId,
        participantIds,
        entryStage: VOLUNTARY_CONSOLATION,
        entryStatus: DIRECT_ACCEPTANCE,
      }).success,
    ).toBe(true);
    const { structures, links } = engine.generateVoluntaryConsolation({ drawId, automated: true });
    expect(engine.attachConsolationStructures({ drawId, structures, links }).success).toBe(true);
  } else if (attach === 'playoffs') {
    const structureId = storedRecord().events![0].drawDefinitions![0].structures![0].structureId;
    expect(engine.addPlayoffStructures({ drawId, structureId, roundNumbers: [1, 2, 3] }).success).toBe(true);
  }
  const prepared = structuredClone(storedRecord());
  const attached = { consolation: 'Voluntary Consolation', playoffs: '9-16' };
  const structureName = attach
    ? attached[attach]
    : prepared.events![0].drawDefinitions![0].structures![0].structureName;
  const at = (roundPosition: number, roundNumber = 1) => findTarget({ structureName, roundPosition, roundNumber });
  const restore = () => expect(engine.setState(structuredClone(prepared)).success).toBe(true);
  return { at, restore };
}

function state() {
  const matches: HydratedMatchUp[] = engine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  const standings = matches.map(({ matchUpId, sides, finishingRound }) => ({ matchUpId, sides, finishingRound }));
  return { record: snapshot().record, standings };
}

function enter(
  matchUpId: string,
  outcome: MatchUpOutcome,
  route: 'bulk' | 'forced' | 'single' = 'single',
  propagateExitStatus: boolean | null = true,
  propagateRetirementAsExit = true,
  doubleExitPropagateBye = true,
) {
  const recordBefore = canonicalJson(storedRecord());
  const recorder = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const notices: string[] = [];
  deleteNotices();
  setSubscriptions({
    subscriptions: Object.fromEntries(
      TOPICS.map((topic) => [
        topic,
        (items: unknown[]) => items.forEach((item) => notices.push(topic + ' ' + canonicalJson(item))),
      ]),
    ),
  });
  const { tournamentId, events } = storedRecord();
  const row = { tournamentId, eventId: events![0].eventId, drawId, matchUpId, ...structuredClone(outcome) };
  const flags = {
    propagateExitStatus: propagateExitStatus ?? undefined,
    propagateRetirementAsExit,
    policyDefinitions: { progression: { doubleExitPropagateBye } },
  };
  const result =
    route === 'bulk'
      ? engine.bulkMatchUpStatusUpdate({ outcomes: [row], ...flags })
      : engine.setMatchUpStatus({
          drawId,
          matchUpId,
          outcome: structuredClone(outcome),
          force: route === 'forced',
          ...flags,
        });
  setSubscriptions({ subscriptions: {} });
  expect(result.success, JSON.stringify(result)).toBe(true);
  if (route === 'bulk')
    expect(result.results).toStrictEqual([
      { tournamentId, eventId: row.eventId, drawId, matchUpId, outcomeIndex: 0, success: true },
    ]);
  assertResultNotices({ recordBefore, record: canonicalJson(storedRecord()), notices });
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect.soft(recorder.mock.calls).toHaveLength(0);
  expect.soft(old.mock.calls).toHaveLength(0);
  return { result: captureReturn(result), ...state() };
}

describe.each([SINGLES, DOUBLES])('%s arrivals', (eventType) => {
  it('carries two meeting exits past the semifinal in an independent consolation', () => {
    const { at, restore } = start(eventType, 16, { attach: 'consolation' });
    enter(at(3), both);
    const before = enter(at(1), both);
    const actual = enter(at(4), both);
    expect(stored(at(1, 3)).matchUpStatus).toBe(DEFAULTED);
    restore();
    enter(at(1), both);
    enter(at(3), both);
    expect(state()).toStrictEqual({ record: before.record, standings: before.standings });
    expect(enter(at(4), both)).toStrictEqual(actual);
    restore();
    enter(at(3), both);
    enter(at(4), both);
    enter(at(1), both);
    expect(state()).toStrictEqual({ record: actual.record, standings: actual.standings });
  });

  it.each(['forced', 'bulk'] as const)(
    'keeps the points on a pending default when the other winner arrives via %s',
    (route) => {
      const { at, restore } = start(eventType, 4);
      const score = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };
      const award = { matchUpStatus: DEFAULTED, winningSide: 2, score } as const;
      enter(at(1), win);
      enter(at(1, 2), award);
      expect(stored(at(1, 2))).not.toHaveProperty('winningSide');
      expect(stored(at(1, 2)).score?.sets).toStrictEqual(score.sets);
      const actual = enter(at(2), win, route);
      expect(stored(at(1, 2))).toMatchObject(award);
      const final = at(1, 2);
      const first = at(1);
      const second = at(2);
      const key = JSON.stringify([
        'winner',
        storedRecord().events![0].drawDefinitions![0].structures![0].structureId,
        first,
      ]);
      const mark = { [key]: { matchUpStatus: DEFAULTED, previousMatchUpStatus: DEFAULTED, sourceMatchUpId: final } };
      const later = () => {
        for (const matchUpId of [first, second]) {
          const before = state();
          expectBlockedClear(engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(clear) }), final);
          expect(state()).toStrictEqual(before);
        }
        const scored = structuredClone(storedRecord());
        const fromFinal = (outcome: MatchUpOutcome) => {
          expect(engine.setState(structuredClone(scored)).success).toBe(true);
          return enter(final, outcome);
        };
        return { cleared: fromFinal(clear), repeated: fromFinal(award), changed: fromFinal({ winningSide: 1 }) };
      };
      const withReceipt = later();
      // Both entry orders describe the same final. Only the early default
      // names the final itself in a receipt for the seated player.
      const actualFinal = matchUpsOf(actual.record.events![0].drawDefinitions![0].structures![0])!.find(
        (m) => m.matchUpId === final,
      )!;
      expect(actualFinal.sideExitProvenance).toStrictEqual(mark);
      delete actualFinal.sideExitProvenance;
      restore();
      enter(at(1), win);
      const direct = enter(at(2), win, route);
      expect(direct.result).toStrictEqual(actual.result);
      enter(at(1, 2), award);
      expect(stored(final)).not.toHaveProperty('sideExitProvenance');
      expect(state()).toStrictEqual({ record: actual.record, standings: actual.standings });
      const withoutReceipt = later();
      expect.soft(withReceipt.cleared).toStrictEqual(withoutReceipt.cleared);
      expect.soft(withReceipt.changed).toStrictEqual(withoutReceipt.changed);
      expect.soft(withReceipt.repeated).toStrictEqual(withoutReceipt.repeated);
    },
  );

  it.each([true, false])('replaces a double exit in an attached playoff beside a retirement, carried %s', (carry) => {
    const { at, restore } = start(eventType, 16, { attach: 'playoffs' });
    enter(at(2), retired, 'single', true, carry);
    const before = enter(at(1), out);
    const actual = enter(at(1), win, 'single', false, carry);
    restore();
    enter(at(2), retired, 'single', true, carry);
    expect(enter(at(1), win, 'single', false, carry)).toStrictEqual(actual);
    restore();
    enter(at(1), out);
    enter(at(2), retired, 'single', true, carry);
    expect(state()).toStrictEqual({ record: before.record, standings: before.standings });
  });

  it.each(['clear', 'correct', 'replace opposite exit'] as const)(
    '%s with the earlier walkover label on a carried retirement',
    (action) => {
      const { at, restore } = start(eventType, 16, { attach: 'playoffs' });
      const donor = at(2);
      enter(donor, retired);
      enter(at(1), out);
      // Earlier records carried the effective status in both fields on the linked path.
      function reloadEarlier(count: number) {
        const record = structuredClone(storedRecord());
        const linked = record.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === '13-16')!;
        let labels = 0;
        for (const match of matchUpsOf(linked)!) {
          for (const origin of Object.values(match.sideExitProvenance ?? {})) {
            if (origin.sourceMatchUpId !== donor) continue;
            expect(origin).toMatchObject({ matchUpStatus: WALKOVER, previousMatchUpStatus: RETIRED });
            origin.previousMatchUpStatus = WALKOVER;
            labels++;
          }
        }
        expect(labels).toBe(count);
        expect(engine.setState(record).success).toBe(true);
      }
      reloadEarlier(2);
      const changeOther = action === 'replace opposite exit';
      const actual = enter(changeOther ? at(1) : donor, action === 'clear' ? clear : win, 'single', false);
      restore();
      if (changeOther) {
        enter(donor, retired);
        reloadEarlier(1);
        enter(at(1), win, 'single', false);
      } else {
        enter(at(1), out);
        if (action === 'correct') enter(donor, win, 'single', false);
      }
      expect(state()).toStrictEqual({ record: actual.record, standings: actual.standings });
    },
  );
  it.each([7, 8])('delivers a retirement past byes on a bulk double exit with %i entrants', (count) => {
    const { at, restore } = start(eventType, 8, {
      drawType: FEED_IN_CHAMPIONSHIP,
      participantsCount: count,
      nonRandom: 71000070,
    });
    enter(at(3), out);
    enter(at(4), retired);
    const actual = enter(at(2), out, 'bulk');
    restore();
    enter(at(3), out);
    enter(at(2), out, 'bulk');
    enter(at(4), retired);
    expect(state()).toStrictEqual({ record: actual.record, standings: actual.standings });
  });
  it('reinstates the same linked retirement after a bulk result is corrected twice', () => {
    const { at, restore } = start(eventType, 8, {
      drawType: FEED_IN_CHAMPIONSHIP,
      participantsCount: 7,
      nonRandom: 71000014,
    });
    const loss = { matchUpStatus: RETIRED, winningSide: 1 } as const;
    enter(at(4), loss);
    const initial = enter(at(3), both, 'bulk', false);
    const changed = enter(at(3), win, 'bulk', false);
    expect(enter(at(3), both, 'bulk', false)).toStrictEqual(initial);
    restore();
    enter(at(4), loss);
    expect(enter(at(3), win, 'bulk', false)).toStrictEqual(changed);
  });
  it('keeps the retiring loser on the linked side when a winner arrives', () => {
    const { at, restore } = start(eventType, 8, { drawType: PLAYOFF });
    const walk = { matchUpStatus: WALKOVER, winningSide: 1 } as const;
    enter(at(4), retired);
    enter(at(2), win);
    enter(at(3), both);
    const actual = enter(at(1), walk, 'forced');
    restore();
    enter(at(4), retired);
    enter(at(3), both);
    enter(at(2), win);
    expect(enter(at(1), walk, 'forced')).toStrictEqual(actual);
  });
});

const walked = { matchUpStatus: WALKOVER, winningSide: 1 } as const;
const walkedSecond = { matchUpStatus: WALKOVER, winningSide: 2 } as const;
const defaulted = { matchUpStatus: DEFAULTED, winningSide: 1 } as const;
const defaultedSecond = { matchUpStatus: DEFAULTED, winningSide: 2 } as const;
const first = { winningSide: 1 } as const;
const loss = { matchUpStatus: RETIRED, winningSide: 1 } as const;
const scored = (winningSide: 1 | 2) =>
  mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide }).outcome;

describe.each([SINGLES, DOUBLES])('standing claims in %s', (eventType) => {
  function bracket(
    drawType: DrawTypeUnion,
    drawSize: number,
    participantsCount: number,
    nonRandom: number,
    doubleExitPropagateBye = true,
  ) {
    const { at, restore } = start(eventType, drawSize, { drawType, participantsCount, nonRandom });
    function play(
      round: number,
      position: number,
      outcome: MatchUpOutcome,
      carry: boolean | null = true,
      name?: string,
    ) {
      const id = name
        ? findTarget({ structureName: name, roundNumber: round, roundPosition: position })
        : at(position, round);
      return enter(id, outcome, 'single', carry, false, doubleExitPropagateBye);
    }
    return { play, restore, at };
  }

  it('withdraws a walkover where an earlier default remains beyond the loser link', () => {
    const { play, restore } = bracket(PLAYOFF, 8, 7, 71000160);
    play(1, 2, walked);
    const before = play(1, 4, defaulted);
    play(1, 3, walkedSecond);
    const actual = play(1, 3, clear);
    expect(actual.record).toStrictEqual(before.record);
    restore();
    play(1, 2, walked);
    play(1, 4, defaulted);
    expect(state()).toStrictEqual({ record: actual.record, standings: actual.standings });
  });

  it('changes the carried exit without replacing an entered playoff result', () => {
    const { play, restore } = bracket(PLAYOFF, 16, 10, eventType === SINGLES ? 71000521 : 1, false);
    function setup(outcome: MatchUpOutcome) {
      play(2, 3, first);
      play(1, 4, defaultedSecond);
      play(2, 1, outcome);
      play(1, 7, walkedSecond, null);
      play(2, 4, defaultedSecond);
      play(2, 2, retired);
      play(2, 1, walked, true, '5-8');
    }
    setup(walked);
    const actual = play(2, 1, defaulted);
    restore();
    setup(defaulted);
    expect(state()).toStrictEqual({ record: actual.record, standings: actual.standings });
  });

  it('changes a double default in the final to a double walkover', () => {
    const { play, restore } = bracket(DOUBLE_ELIMINATION, 8, 6, 70000052);
    function finalists() {
      play(1, 2, loss, false);
      play(2, 1, walked);
      play(1, 3, defaultedSecond, false);
      play(2, 2, both);
      play(3, 1, first, true, 'Backdraw');
    }
    finalists();
    play(4, 1, both, null);
    const actual = play(4, 1, out, null);
    const decider = findTarget({ structureName: 'Decider', roundNumber: 1, roundPosition: 1 });
    expect(stored(decider).matchUpStatus).toBe(BYE);
    const cleared = play(4, 1, clear);
    expect(stored(decider).matchUpStatus).toBe(TO_BE_PLAYED);
    restore();
    finalists();
    expect(state()).toStrictEqual({ record: cleared.record, standings: cleared.standings });
    expect(play(4, 1, out, null)).toStrictEqual(actual);
  });

  it('combines semifinal exits after the first losses have already filled the consolation', () => {
    const { play, restore } = bracket(FIRST_MATCH_LOSER_CONSOLATION, 8, 8, 70000089, false);
    function openers() {
      play(1, 3, walkedSecond);
      play(1, 1, scored(2), false);
      play(1, 4, walkedSecond);
      play(1, 2, scored(2), null);
    }
    openers();
    play(2, 2, out, false);
    const actual = play(2, 1, both);
    restore();
    openers();
    play(2, 1, both);
    play(2, 2, out, false);
    expect(state()).toStrictEqual({ record: actual.record, standings: actual.standings });
  });

  it('replaces a semifinal walkover after an opening win became a walkover', () => {
    const { play, restore } = bracket(FIRST_MATCH_LOSER_CONSOLATION, 8, 8, 70000089, false);
    function openers() {
      play(1, 3, walkedSecond);
      play(1, 1, scored(2), false);
      play(1, 4, walkedSecond);
    }
    openers();
    play(1, 2, scored(2), null);
    play(2, 1, walkedSecond, false);
    play(1, 2, walkedSecond);
    play(2, 2, out, false);
    const actual = play(2, 1, both);
    restore();
    openers();
    play(1, 2, walkedSecond);
    play(2, 2, out, false);
    play(2, 1, both);
    expect(state()).toStrictEqual({ record: actual.record, standings: actual.standings });
  });

  it('withdraws the earlier walkover before the opposite loss changes', () => {
    const { play, restore } = bracket(OLYMPIC, 8, 7, 70000223);
    play(1, 3, loss, false);
    play(1, 4, walkedSecond);
    play(1, 4, retired, null);
    const actual = play(1, 3, walked);
    restore();
    play(1, 4, retired, null);
    play(1, 3, walked);
    expect(state()).toStrictEqual({ record: actual.record, standings: actual.standings });
  });

  it('adds the other carry after the winner has played on', () => {
    const { play, restore } = bracket(FEED_IN_CHAMPIONSHIP, 16, 16, 70000847);
    function results(carry: true | null) {
      play(1, 2, walked);
      play(1, 1, walked, carry);
      play(1, 8, defaulted, null);
      play(1, 7, both);
      play(2, 1, scored(1));
      play(1, 5, walkedSecond, null);
      play(1, 2, loss, null);
    }
    results(null);
    const actual = play(1, 1, walked);
    restore();
    play(1, 2, loss, null);
    play(1, 1, walked);
    play(1, 8, defaulted, null);
    play(1, 7, both);
    play(2, 1, scored(1));
    play(1, 5, walkedSecond, null);
    expect(state()).toStrictEqual({ record: actual.record, standings: actual.standings });
  });

  it.each([OLYMPIC, COMPASS] as const)('repairs a saved retirement with a stale walkover in %s', (drawType) => {
    const { play, restore, at } = bracket(drawType, 8, 8, 1);
    play(1, 3, first);
    play(1, 4, walkedSecond);
    const donor = at(4);
    const target = stored(donor).loserMatchUpId!;
    expect(stored(target).matchUpStatus).toBe(WALKOVER);
    // Older records changed the source to a retirement without withdrawing the award.
    stored(donor).matchUpStatus = RETIRED;
    const saved = structuredClone(storedRecord());
    for (const carry of [null, false]) {
      expect(engine.setState(structuredClone(saved)).success).toBe(true);
      const repaired = play(1, 4, retired, carry);
      expect(stored(target).matchUpStatus).toBe(TO_BE_PLAYED);
      restore();
      play(1, 3, first);
      const fresh = play(1, 4, retired, carry);
      expect(repaired.record).toStrictEqual(fresh.record);
      expect(repaired.standings).toStrictEqual(fresh.standings);
      // Preserve the local return on this older input, including the absence of context.
      expect(repaired.result).toStrictEqual({ result: { success: true }, arrayStack: true });
    }
    expect(engine.setState(saved).success).toBe(true);
    const actual = play(1, 4, clear);
    restore();
    play(1, 3, first);
    expect(state()).toStrictEqual({ record: actual.record, standings: actual.standings });
  });

  function playedFinal(exit: MatchUpOutcome) {
    const { play, at, restore } = bracket(COMPASS, 8, 8, 1);
    function standing() {
      play(1, 1, first);
      play(1, 2, first);
      play(1, 3, first);
      play(1, 1, first, true, 'West');
    }
    standing();
    play(1, 4, exit);
    play(2, 1, win, true, 'West');
    const blockingMatchUpId = findTarget({ structureName: 'West', roundNumber: 2, roundPosition: 1 });
    return { play, source: at(4), blockingMatchUpId, restore, standing };
  }

  it.each([WALKOVER, DEFAULTED] as const)('refuses to withdraw a %s under an entered final', (matchUpStatus) => {
    const { play, restore, source, blockingMatchUpId, standing } = playedFinal({ matchUpStatus, winningSide: 2 });
    const before = structuredClone(storedRecord());
    const notify = vi.fn();
    deleteNotices();
    setSubscriptions({ subscriptions: Object.fromEntries(TOPICS.map((topic) => [topic, notify])) });
    const recorder = vi.spyOn(recording, 'recordWholeCall').mockClear();
    const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
    for (const propagateRetirementAsExit of [false, true]) {
      const answer = engine.setMatchUpStatus({
        drawId,
        matchUpId: source,
        outcome: structuredClone(retired),
        propagateRetirementAsExit,
      });
      expect(answer.success).toBeUndefined();
      expect(answer.error).toStrictEqual(CANNOT_CHANGE_OUTCOME);
      expect(answer.context).toMatchObject({ blockingMatchUpId });
      expect(storedRecord()).toStrictEqual(before);
    }
    expect(notify).not.toHaveBeenCalled();
    expect(recorder).not.toHaveBeenCalled();
    expect(old).not.toHaveBeenCalled();
    setSubscriptions({ subscriptions: {} });

    play(2, 1, clear, true, 'West');
    const actual = play(1, 4, retired, null);
    restore();
    standing();
    play(1, 4, retired, null);
    expect(state()).toStrictEqual({ record: actual.record, standings: actual.standings });
  });

  it('clears an older saved retirement starting with the entered final', () => {
    const { play, source, restore, standing } = playedFinal(walkedSecond);
    // Before the guard, a correction changed only the source and left the award.
    stored(source).matchUpStatus = RETIRED;
    expect(engine.setState(structuredClone(storedRecord())).success).toBe(true);
    play(2, 1, clear, true, 'West');
    const actual = play(1, 4, clear);
    restore();
    standing();
    expect(state()).toStrictEqual({ record: actual.record, standings: actual.standings });
  });

  it('leaves the same finalists in place when the final is entered again', () => {
    const { play, restore } = bracket(DOUBLE_ELIMINATION, 8, 5, 70000963);
    function finalists() {
      play(2, 2, walkedSecond, false);
      play(1, 2, both, false);
      play(3, 1, defaulted);
    }
    finalists();
    play(4, 1, win);
    const actual = play(4, 1, win);
    restore();
    finalists();
    expect(play(4, 1, win)).toStrictEqual(actual);
  });
});
