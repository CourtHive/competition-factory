import { observeMutation } from '@Tests/testHarness/exitPropagation/transitions';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';
import path from 'path';
import fs from 'fs';

// constants
import { DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * AN EXIT INTO AN AWAITED SEAT LEAVES NOTHING BELOW IT UNTIL THE ARRIVAL, WHICH RESOLVES OR CONVERGES IT (census S4, F2
 * run 16, COMPASS 32/30 seed 20599089, shrunk from 30 steps to 12; arms `off` and `policyoff`).
 *
 * `East|1|13`'s walkover sends its loser into `West|1|7`, whose other seat awaits the loser of `East|1|14`. The exit is
 * pending: no winningSide, nobody advances to `West|2|4`, and the carrier is not sent on to the South. The census
 * schedule then recorded a result below it, in `South|3|1`; that result was reachable only through the carrier sent on
 * by an exit decided for an empty seat, and with the exit pending `South|3|1` has nobody in it: the entry is refused,
 * over an untouched draw.
 *
 * `East|1|14` DEFAULTED sends its loser into the awaited seat carrying an exit of its own, and the two converge into a
 * double exit (RULE 4) whose produced walkover waits, pending, in `West|2|4`. The arrival was once carried past the
 * seat, because a convergence would take back the result recorded below, and `progressExitStatus` asked that on a view
 * without the tournament record, so the convergence was refused after the arrival had been written. There is now no
 * result below to protect. Played instead, `East|1|14` sends a loser the walkover is decided for: they advance to
 * `West|2|4`, and the carrier goes on over the loser link, past `South|1|4`'s BYE, into `South|2|2`.
 */

const FIXTURE = path.join(__dirname, '../../fixtures/exitPropagation/carryPastSeesARecordedResultBelow20599089.json');
const { config, steps } = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
const coordinate = (matchUp: any) => `${matchUp.structureName}|${matchUp.roundNumber}|${matchUp.roundPosition}`;
const RECORDED_BELOW = steps.findIndex((step: any) => coordinate(step) === 'South|3|1');
const ARRIVAL = steps.at(-1);

function draw(drawId: string) {
  const matchUps = (): any[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
  const at = (key: string) => matchUps().find((matchUp) => coordinate(matchUp) === key);
  const participantAt = (key: string, sideNumber: number) =>
    at(key)?.sides?.find((side: any) => side.sideNumber === sideNumber)?.participantId;
  const participants = (key: string) => (at(key)?.sides ?? []).map((side: any) => side.participantId).filter(Boolean);
  const play = (step: any) =>
    observeMutation({
      propagateExitStatus: config.propagateExitStatus,
      matchUpId: at(coordinate(step)).matchUpId,
      outcome: step.outcome,
      drawId,
    });

  setSubscriptions({});
  expect(prepareDraw(config, drawId)).toBe(true);
  for (const step of steps.slice(0, RECORDED_BELOW)) {
    const played: any = play(step);
    expect(played.error).toBeUndefined();
    // a divergence the differential pipeline throws is caught into `thrown`, not `error`
    expect(played.thrown).toBeUndefined();
  }
  return { at, participantAt, participants, play, matchUps };
}

it('the walkover into West|1|7 is pending, and nothing below it can be recorded', () => {
  const { at, participantAt, participants, play, matchUps } = draw('pending-below');
  const carrier = participantAt('East|1|13', 2);

  expect(at('West|1|7').matchUpStatus).toEqual(WALKOVER);
  expect(at('West|1|7').winningSide).toBeUndefined();
  expect(participants('West|1|7')).toEqual([carrier]);
  expect(participants('West|2|4')).toEqual([]);
  for (const key of ['South|1|4', 'South|2|2', 'South|3|1']) expect(participants(key)).not.toContain(carrier);

  const before = JSON.stringify(matchUps());
  const recorded: any = play(steps[RECORDED_BELOW]);
  expect(recorded.error).toBeDefined();
  expect(JSON.stringify(matchUps())).toEqual(before);
  expect(at('South|3|1').matchUpStatus).toEqual(TO_BE_PLAYED);
  expect(at('South|3|1').winningSide).toBeUndefined();
});

it('the defaulted arrival converges with the pending walkover into a double exit', () => {
  const { at, participantAt, participants, play } = draw('converged-below');
  const carrier = participantAt('East|1|13', 2);
  const arrival = participantAt('East|1|14', 2);

  const last: any = play(ARRIVAL);
  expect(last.error).toBeUndefined();
  expect(last.thrown).toBeUndefined();
  expect(last.invariantViolations ?? []).toEqual([]);

  expect(at('West|1|7').matchUpStatus).toEqual(DOUBLE_WALKOVER);
  expect(at('West|1|7').winningSide).toBeUndefined();
  expect(participants('West|1|7')).toEqual([carrier, arrival]);
  expect(at('West|2|4').matchUpStatus).toEqual(WALKOVER);
  expect(at('West|2|4').winningSide).toBeUndefined();
  expect(participants('West|2|4')).toEqual([]);
});

it('a played arrival is decided for, advances, and the carrier goes on over the loser link', () => {
  const { at, participantAt, participants, play } = draw('decided-below');
  const carrier = participantAt('East|1|13', 2);
  const arrival = participantAt('East|1|14', 2);

  const played: any = play({ ...ARRIVAL, outcome: { winningSide: 1 } });
  expect(played.error).toBeUndefined();
  expect(played.invariantViolations ?? []).toEqual([]);

  expect(at('West|1|7')).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
  expect(participantAt('West|1|7', 2)).toEqual(arrival);
  expect(participants('West|2|4')).toContain(arrival);
  expect(participants('South|2|2')).toContain(carrier);
  expect(participantAt('South|2|2', at('South|2|2').winningSide)).not.toEqual(carrier);
});
