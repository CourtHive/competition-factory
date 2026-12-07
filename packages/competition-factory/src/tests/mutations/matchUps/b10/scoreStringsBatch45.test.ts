import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { generateScoreString } from '@Scoring/views/generateScoreString';
import { matchUpScore } from '@Scoring/views/matchUpScore';
import { reverseScore } from '@Scoring/views/reverseScore';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { ABANDONED, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

describe('abandoning tournament matchUps', () => {
  function tournament() {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] });
    tournamentEngine.setState(tournamentRecord);
  }

  it('refuses an empty event or draw selection rather than abandoning every match', () => {
    tournament();
    expect(tournamentEngine.abandonTournamentMatchUps({ eventIds: [] }).error).toEqual(INVALID_VALUES);
    expect(tournamentEngine.abandonTournamentMatchUps({ drawIds: [] }).error).toEqual(INVALID_VALUES);
    const statuses = tournamentEngine.allTournamentMatchUps().matchUps.map((m: any) => m.matchUpStatus);
    expect(statuses).not.toContain(ABANDONED);
  });

  it('leaves a match with live points alone under requireNoScore', () => {
    tournament();
    const record = tournamentEngine.getTournament().tournamentRecord;
    const matchUp = record.events[0].drawDefinitions[0].structures[0].matchUps.find((m: any) => m.roundNumber === 1);
    matchUp.matchUpStatus = IN_PROGRESS;
    matchUp.score = { side1PointScore: 15, side2PointScore: 0 };
    tournamentEngine.setState(record);

    const result: any = tournamentEngine.abandonTournamentMatchUps();
    expect(result.success).toEqual(true);
    expect(result.matchUpIds).not.toContain(matchUp.matchUpId);
  });

  it('sees live points on a score without sets', () => {
    expect(checkScoreHasValue({ score: { side1PointScore: 15 } as any })).toEqual(true);
  });
});

describe('outcomes from score strings', () => {
  it.each([0, 3])('refuses winningSide %s with or without a score', (winningSide) => {
    expect((generateOutcomeFromScoreString({ scoreString: '', winningSide }) as any).error).toEqual(INVALID_VALUES);
    expect((generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide }) as any).error).toEqual(
      INVALID_VALUES,
    );
  });
});

describe('score strings', () => {
  it('does not print a missing tiebreak side as zero', () => {
    const sets = [{ setNumber: 1, side1Score: 7, side2Score: 6, side1TiebreakScore: 7 }];
    expect(generateScoreString({ sets, autoComplete: false })).toEqual('7-6');
  });

  it("does not reorder the caller's sets", () => {
    const sets = [
      { setNumber: 2, side1Score: 6, side2Score: 3 },
      { setNumber: 1, side1Score: 6, side2Score: 4 },
    ];
    expect(generateScoreString({ sets })).toEqual('6-4 6-3');
    expect(sets.map((s) => s.setNumber)).toEqual([2, 1]);
  });

  it('keeps numbered sets in order around an unnumbered one', () => {
    const sets: any[] = [
      { setNumber: 2, side1Score: 6, side2Score: 3 },
      { side1Score: 6, side2Score: 2 },
      { setNumber: 1, side1Score: 6, side2Score: 4 },
    ];
    expect(String(generateScoreString({ sets })).startsWith('6-4')).toEqual(true);
  });

  it('keeps notes, duration and games through two reversals', () => {
    const set: any = {
      setNumber: 1,
      side1Score: 6,
      side2Score: 4,
      notes: 'rain',
      duration: 'PT40M',
      games: [{ winningSide: 1 }],
    };
    const once = reverseScore({ score: { sets: [set] } }).reversedScore!;
    const twice = reverseScore({ score: { sets: once.sets } }).reversedScore!;
    expect(twice.sets[0]).toMatchObject({ notes: 'rain', duration: 'PT40M', side1Score: 6, side2Score: 4 });
    expect((twice.sets[0] as any).games).toHaveLength(1);
  });

  it('returns the sets of an absent score inside score', () => {
    const result: any = matchUpScore({});
    expect(result.score?.sets).toEqual([]);
  });

  it('phases an overtime result whose sets have no set numbers', () => {
    const matchUpFormat = 'PER3XA-S:T20P-O:1SD/T5P-F:TB1';
    const numbered = [
      { setNumber: 1, side1Score: 1, side2Score: 0 },
      { setNumber: 2, side1Score: 0, side2Score: 1 },
      { setNumber: 3, side1Score: 0, side2Score: 0 },
      { setNumber: 4, side1Score: 1, side2Score: 0 },
    ];
    const withNumbers: any = matchUpScore({
      matchUpFormat,
      matchUpStatus: 'COMPLETED',
      winningSide: 1,
      score: { sets: numbered },
    });
    const withoutNumbers: any = matchUpScore({
      matchUpFormat,
      matchUpStatus: 'COMPLETED',
      winningSide: 1,
      score: { sets: numbered.map(({ setNumber, ...set }) => set) },
    });
    expect(withNumbers.score.overtime?.scoreString).toBeDefined();
    expect(withoutNumbers.score.overtime).toEqual(withNumbers.score.overtime);
    expect(withoutNumbers.score.sets.map((s: any) => s.phase)).toEqual(withNumbers.score.sets.map((s: any) => s.phase));
  });
});
