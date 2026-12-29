import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { getTournamentRecords } from '@Global/state/globalState';

import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect } from 'vitest';

// constants and types
import { MAIN, PLAY_OFF, ROUND_ROBIN_WITH_PLAYOFF, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { MatchUp, Tournament } from '@Types/tournamentTypes';

const { INTENNSE_2026 } = tieFormatConstants;

export const drawTypes = [SINGLE_ELIMINATION, ROUND_ROBIN_WITH_PLAYOFF] as const;

export function timedScore(matchUp: MatchUp, winningSide: 1 | 2 = 2) {
  const side1Score = winningSide === 1 ? 15 : 11;
  const side2Score = winningSide === 2 ? 15 : 11;
  const periods = matchUp.matchUpType === 'SINGLES' ? 2 : 1;
  return {
    winningSide,
    score: {
      sets: Array.from({ length: periods }, (_, i) => ({
        setNumber: i + 1,
        side1Score,
        side2Score,
        winningSide,
      })),
      scoreStringSide1: Array(periods).fill(`${side1Score}-${side2Score}`).join(' '),
      scoreStringSide2: Array(periods).fill(`${side2Score}-${side1Score}`).join(' '),
    },
  };
}

// An aggregate tie needs a score for every timed line, including both singles periods.
export function playTimedTeam(drawId: string, team: MatchUp, winningSide: 1 | 2) {
  expect(team.tieMatchUps).toHaveLength(7);
  for (const line of team.tieMatchUps!) {
    const outcome = timedScore(line, winningSide);
    expect(engine.setMatchUpStatus({ drawId, matchUpId: line.matchUpId, outcome }).success).toBe(true);
  }
  expect(engine.findMatchUp({ drawId, matchUpId: team.matchUpId }).matchUp.winningSide).toBe(winningSide);
}

export function setupTimedPlayoff(drawType: (typeof drawTypes)[number]) {
  const linked = drawType === ROUND_ROBIN_WITH_PLAYOFF;
  const drawId = 'timed-playoff';

  mocks.generateTournamentRecord({
    participantsProfile: { participantsCount: 0 },
    drawProfiles: [
      {
        drawId,
        drawType,
        drawSize: linked ? 6 : 4,
        eventType: 'TEAM',
        teamGenders: { MALE: 3, FEMALE: 3 },
        tieFormat: resolveTieFormat(INTENNSE_2026),
        ...(linked && {
          structureOptions: { groupSize: 3, playoffGroups: [{ finishingPositions: [1, 2], structureName: 'Playoff' }] },
        }),
      },
    ],
    nonRandom: 2027,
    setState: true,
  });
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const structures = () =>
    (Object.values(getTournamentRecords())[0] as Tournament).events![0].drawDefinitions![0].structures!;
  const playoff = () => structures().find((s) => s.stage === (linked ? PLAY_OFF : MAIN))!;
  const matches = () => {
    const rounds = matchUpsOf(playoff())!;
    const final = rounds.find((m) => m.roundNumber === 2)!;
    const feeders = rounds.filter((m) => m.winnerMatchUpId === final.matchUpId);
    expect(feeders).toHaveLength(2);
    return [feeders[0], feeders[1], final] as const;
  };
  if (linked) {
    // Complete the source groups and use the factory's actual positioning link to fill the playoff.
    expect(positionAssignmentsOf(playoff())?.some((seat) => seat.participantId)).toBe(false);
    const groupMatches = engine.allDrawMatchUps({
      drawId,
      inContext: true,
      matchUpFilters: { matchUpTypes: ['TEAM'] },
      contextFilters: { stages: [MAIN] },
    }).matchUps;
    expect(groupMatches.length).toBeGreaterThan(0);
    for (const group of groupMatches) {
      const winningSide = group.drawPositions![0] < group.drawPositions![1] ? 1 : 2;
      playTimedTeam(drawId, group, winningSide);
    }
    const structureId = structures().find((s) => s.stage === MAIN)!.structureId;
    expect(engine.automatedPlayoffPositioning({ drawId, structureId }).success).toBe(true);
  }
  const occupied = positionAssignmentsOf(playoff())!
    .map((seat) => seat.participantId)
    .filter(Boolean);
  expect(new Set(occupied).size).toBe(4);
  return { drawId, matches };
}
