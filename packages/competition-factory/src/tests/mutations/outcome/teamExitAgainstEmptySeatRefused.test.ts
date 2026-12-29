import { attachTeamLineUps, playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { getDrawInconsistencies } from '@Query/drawDefinition/getDrawInconsistencies';

import { describe, expect, it } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';

// constants
import { DEFAULTED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { INVALID_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { TEAM_EVENT } from '@Constants/eventConstants';

const { DOMINANT_DUO } = tieFormatConstants;

/**
 * A TEAM DUAL'S EXIT AGAINST AN EMPTY SEAT IS REFUSED AS A SINGLES MATCHUP'S IS (option D narrowed).
 * § 2 row 6, its participants clause (§ 2.1).
 *
 * FIRST_MATCH_LOSER_CONSOLATION 8, DOMINANT_DUO. `Main|1|1`'s loser reaches `Consolation|1|1` dp 3; dp 4 is claimed and
 * empty until `Main|1|2` is decided. A single exit entered there before then is waived only when it awards the exit to
 * an awardable side (§ 2.1, `exitAwardable`): never the participant already present. A singles matchUp refuses
 * `DEFAULTED` to the present side with `ERR_INVALID_MATCHUP_STATUS`. A TEAM dual accepted it: it stores its own sides,
 * so the participants clause read no assignments and passed vacuously. (The awaited dp 4 itself stays awardable on a
 * dual, as C22 pins, where singles refuses it as a phantom.)
 * Accepted, the default went on through `Consolation|2|1`'s BYE, the main loser then arrived on the defaulted side, took
 * the default, and was advanced into the full `Consolation|2|1` under a swallowed `ERR_EXISTING_POSITION_ASSIGNMENT`.
 *
 * CONTROL: an exit with no winner yet (the WALKOVER `Main|1|1`'s double walkover produces in `Main|2|1`) still goes to
 * whoever arrives, and an exit entered against an UNFILLED feed slot is still waived. A winner is set only where a seat
 * is held: the waived exit, and a TEAM dual's exit to the awaited seat, are recorded pending, with no winningSide, and
 * the participant who arrives in the empty seat wins and goes on.
 */

const DRAW_ID = 'd';

const topMatchUps = () =>
  (tournamentEngine.allDrawMatchUps({ drawId: DRAW_ID, inContext: true }).matchUps as any[]).filter(
    (matchUp) => !matchUp.matchUpTieId,
  );
const at = (key: string) => {
  const [structureName, roundNumber, roundPosition] = key.split('|');
  return topMatchUps().find(
    (matchUp) =>
      matchUp.structureName === structureName &&
      matchUp.roundNumber === Number(roundNumber) &&
      matchUp.roundPosition === Number(roundPosition),
  );
};
const set = (key: string, outcome: any) =>
  playFixtureResult({ drawId: DRAW_ID, matchUpId: at(key).matchUpId, outcome });
const participants = (key: string) => at(key).sides.map((side: any) => side.participantId ?? null);
const record = () => JSON.stringify(tournamentEngine.getTournament().tournamentRecord);
const inconsistencies = () =>
  getDrawInconsistencies({ drawDefinition: tournamentEngine.getEvent({ drawId: DRAW_ID }).drawDefinition })
    .inconsistencies ?? [];

function setup(team: boolean) {
  const drawProfile: any = { drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8, drawId: DRAW_ID };
  if (team) Object.assign(drawProfile, { tieFormat: resolveTieFormat(DOMINANT_DUO), eventType: TEAM_EVENT });
  mocksEngine.generateTournamentRecord({ drawProfiles: [drawProfile], nonRandom: 1, setState: true });
  if (team) attachTeamLineUps(DRAW_ID);
}

const TEAM_CASES = [true, false] as const;

describe('an exit against a claimed empty seat is refused, TEAM dual or singles', () => {
  it('TEAM, DEFAULTED to the present team is refused and the record is unchanged', () => {
    setup(true);
    expect(set('Main|1|1', { winningSide: 1 }).success).toEqual(true);
    const [present] = participants('Consolation|1|1');
    expect(present).toBeTruthy();

    const before = record();
    let result: any = set('Consolation|1|1', { matchUpStatus: DEFAULTED, winningSide: 1 });
    expect(result.error?.code).toEqual(INVALID_MATCHUP_STATUS.code);
    expect(record()).toEqual(before);

    // the main loser then arrives on a matchUp to be played, and nothing has gone on from it
    const next = set('Main|1|2', { winningSide: 1 });
    expect(next.success, JSON.stringify(next.error)).toEqual(true);
    const loser = at('Main|1|2').sides[1].participantId;
    const consolation = at('Consolation|1|1');
    expect([consolation.matchUpStatus, consolation.winningSide]).toEqual([TO_BE_PLAYED, undefined]);
    expect(participants('Consolation|1|1')).toEqual([present, loser]);
    expect(participants('Consolation|3|1').filter(Boolean)).toEqual([]);
    expect(inconsistencies()).toEqual([]);
  });

  it.each(TEAM_CASES)(
    'team %s, an exit or a winner awarded to the present side is refused as singles refuses it',
    (team) => {
      setup(team);
      expect(set('Main|1|1', { winningSide: 1 }).success).toEqual(true);

      const before = record();
      for (const outcome of [
        { matchUpStatus: DEFAULTED, winningSide: 1 },
        { matchUpStatus: WALKOVER, winningSide: 1 },
        { winningSide: 1 },
      ]) {
        let result: any = set('Consolation|1|1', outcome);
        expect(result.error?.code, JSON.stringify(outcome)).toEqual(INVALID_MATCHUP_STATUS.code);
      }
      expect(record()).toEqual(before);
    },
  );
});

describe('CONTROL: the waiver and the produced exit are unchanged', () => {
  // the awaited seat: dp 4 is claimed by the main loser still to come. A singles matchUp refuses it as a phantom; a TEAM
  // dual keeps accepting it (C22, `ownedDirectionWrites.unreached`)
  it.each(TEAM_CASES)('team %s, an exit to the awaited seat waits for it, pending', (team) => {
    setup(team);
    expect(set('Main|1|1', { winningSide: 1 }).success).toEqual(true);
    const [present] = participants('Consolation|1|1');

    let result: any = set('Consolation|1|1', { matchUpStatus: DEFAULTED, winningSide: 2 });
    if (!team) {
      expect(result.error?.code).toEqual(INVALID_MATCHUP_STATUS.code);
      return;
    }
    expect(result.success, JSON.stringify(result.error)).toEqual(true);
    // nobody holds dp 4 yet: the default is recorded, its winner waits for the seat
    expect([at('Consolation|1|1').matchUpStatus, at('Consolation|1|1').winningSide]).toEqual([DEFAULTED, undefined]);
    expect(participants('Consolation|2|1').filter(Boolean)).toEqual([]);

    // the main loser arrives in dp 4 and wins the default
    result = set('Main|1|2', { winningSide: 1 });
    expect(result.success, JSON.stringify(result.error)).toEqual(true);
    const loser = at('Main|1|2').sides[1].participantId;
    expect(participants('Consolation|1|1')).toEqual([present, loser]);
    expect([at('Consolation|1|1').matchUpStatus, at('Consolation|1|1').winningSide]).toEqual([DEFAULTED, 2]);
    expect(participants('Consolation|2|1')).toContain(loser);
    expect(participants('Consolation|2|1')).not.toContain(present);
    expect(inconsistencies()).toEqual([]);
  });

  it.each(TEAM_CASES)('team %s, an exit against an unfilled feed slot is still waived', (team) => {
    setup(team);
    expect(set('Main|1|1', { winningSide: 1 }).success).toEqual(true);

    // `Main|2|1` holds dp 1; its other seat is fed by `Main|1|2`, still to be played
    const [present] = participants('Main|2|1');
    let result: any = set('Main|2|1', { matchUpStatus: WALKOVER, winningSide: 2 });
    expect(result.success, JSON.stringify(result.error)).toEqual(true);
    // waived and pending: the walkover is recorded, its winner waits for the fed seat
    expect([at('Main|2|1').matchUpStatus, at('Main|2|1').winningSide]).toEqual([WALKOVER, undefined]);
    expect(participants('Main|3|1').filter(Boolean)).toEqual([]);

    // `Main|1|2`'s winner arrives in the fed seat, wins the walkover and goes on
    result = set('Main|1|2', { winningSide: 1 });
    expect(result.success, JSON.stringify(result.error)).toEqual(true);
    const winner = at('Main|1|2').sides[0].participantId;
    expect(participants('Main|2|1')).toEqual([present, winner]);
    expect([at('Main|2|1').matchUpStatus, at('Main|2|1').winningSide]).toEqual([WALKOVER, 2]);
    expect(participants('Main|3|1')).toContain(winner);
    expect(participants('Main|3|1')).not.toContain(present);
    expect(inconsistencies()).toEqual([]);
  });

  it.each(TEAM_CASES)('team %s, the produced walkover goes to whoever arrives', (team) => {
    setup(team);
    expect(set('Main|1|1', { matchUpStatus: DOUBLE_WALKOVER }).success).toEqual(true);
    const produced = at('Main|2|1');
    expect([produced.matchUpStatus, produced.winningSide]).toEqual([WALKOVER, undefined]);

    let result: any = set('Main|1|2', { winningSide: 1 });
    expect(result.success, JSON.stringify(result.error)).toEqual(true);
    const winner = at('Main|1|2').sides[0].participantId;
    expect([at('Main|2|1').matchUpStatus, at('Main|2|1').winningSide]).toEqual([WALKOVER, 2]);
    expect(participants('Main|3|1')).toContain(winner);
    expect(inconsistencies()).toEqual([]);
  });
});
