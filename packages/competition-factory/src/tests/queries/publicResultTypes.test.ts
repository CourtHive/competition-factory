/**
 * Public result and argument types declare what the values are.
 */
import { participantScheduledMatchUps } from '@Query/matchUps/participantScheduledMatchUps';
import { getScheduleTiming } from '@Query/extensions/matchUpFormatTiming/getScheduleTiming';
import { getMatchUpScheduleDetails } from '@Query/matchUp/getMatchUpScheduleDetails';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { getAggregateTeamResults } from '@Query/scales/getAggregateTeamResults';
import { analyzeMatchUp } from '@Query/matchUp/analyzeMatchUp';
import { describe, expect, expectTypeOf, it } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// types
import type { StageTypeUnion } from '@Types/tournamentTypes';
import type { AnalyzeMatchUpResult } from '@Query/matchUp/analyzeMatchUp';
import type { StructureParticipation } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

type SuccessOf<T> = Exclude<T, { error: unknown }>;
type ResolvedScheduleTiming = ReturnType<typeof getScheduleTiming>['scheduleTiming'];

describe('public types declare the values', () => {
  it('analyzeMatchUp: side score arrays hold numbers, a point score string, and missing values', () => {
    expectTypeOf<AnalyzeMatchUpResult['sideGameScores']>().toEqualTypeOf<(number | undefined)[] | undefined>();
    expectTypeOf<AnalyzeMatchUpResult['sideTiebreakScores']>().toEqualTypeOf<(number | undefined)[] | undefined>();
    expectTypeOf<AnalyzeMatchUpResult['sidePointScores']>().toEqualTypeOf<
      (number | string | undefined)[] | undefined
    >();

    const result = analyzeMatchUp({
      matchUp: {
        matchUpFormat: 'SET3-S:6/TB7',
        score: { sets: [{ setNumber: 1, side1Score: 3, side1PointScore: 'AD', side2PointScore: 40 }] },
      },
      setNumber: 1,
    });
    expect(result.sideGameScores).toEqual([3, undefined]);
    expect(result.sidePointScores).toEqual(['AD', 40]);
  });

  it('participantScheduledMatchUps: scheduledMatchUps is keyed by date', () => {
    type Scheduled = SuccessOf<ReturnType<typeof participantScheduledMatchUps<HydratedMatchUp>>>;
    expectTypeOf<Scheduled['scheduledMatchUps']>().toEqualTypeOf<Record<string, HydratedMatchUp[]>>();
  });

  it('getAggregateTeamResults: results are keyed by participantId', () => {
    type Results = Extract<ReturnType<typeof getAggregateTeamResults>, { teamResults: unknown }>;
    expectTypeOf<Results['teamResults'][string]['win']>().toEqualTypeOf<number>();
    expectTypeOf<Results['individualResults'][string]['points']>().toEqualTypeOf<number>();
  });

  it('scheduleTiming is what getScheduleTiming resolves', () => {
    expectTypeOf<Parameters<typeof getAllStructureMatchUps>[0]['scheduleTiming']>().toEqualTypeOf<
      ResolvedScheduleTiming | undefined
    >();
    expectTypeOf<Parameters<typeof getMatchUpScheduleDetails>[0]['scheduleTiming']>().toEqualTypeOf<
      ResolvedScheduleTiming | undefined
    >();
  });

  it('StructureParticipation: rankingStage and stageSequence are copied from optional matchUp fields', () => {
    expectTypeOf<StructureParticipation['rankingStage']>().toEqualTypeOf<StageTypeUnion | undefined>();
    expectTypeOf<StructureParticipation['stageSequence']>().toEqualTypeOf<number | undefined>();

    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4 }],
      completeAllMatchUps: true,
      setState: true,
    });
    const { participants } = tournamentEngine.getParticipants({ withRankingProfile: true });
    const participation = participants.flatMap((p: any) => p.draws ?? []).flatMap((d: any) => d.structureParticipation);
    expect(participation.length).toBeGreaterThan(0);
  });
});
