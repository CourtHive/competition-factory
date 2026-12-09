import { BOTTOM_UP, TOP_DOWN, LOSER, WINNER } from '@Constants/drawDefinitionConstants';

import type { MatchUp, RoundDrawLink, Structure } from '@Types/tournamentTypes';

type EliminationRounds = Pick<Structure, 'structureId'> & {
  matchUps: (MatchUp & { roundNumber: number })[];
};

export function doubleEliminationLinks({
  mainStructure,
  consolationStructure,
  deciderStructure,
}: {
  mainStructure: EliminationRounds;
  consolationStructure: EliminationRounds;
  deciderStructure: Pick<EliminationRounds, 'structureId'>;
}): RoundDrawLink[] {
  const consolationMatchUps = consolationStructure.matchUps;

  // roundsFed are those rounds which are generated with drawPositions (not undefined or undefined)
  const roundsFed = consolationMatchUps.reduce<number[]>((rf, matchUp) => {
    const drawPositions = (matchUp.drawPositions ?? []).filter(Boolean);
    return drawPositions.length && !rf.includes(matchUp.roundNumber) ? rf.concat(matchUp.roundNumber) : rf;
  }, []);

  const mainFinalRound = mainStructure.matchUps.reduce<number | undefined>((finalRound, matchUp) => {
    return !finalRound || matchUp.roundNumber > finalRound ? matchUp.roundNumber : finalRound;
  }, undefined);

  const consolationFinalRound = consolationStructure.matchUps.reduce<number | undefined>((finalRound, matchUp) => {
    return !finalRound || matchUp.roundNumber > finalRound ? matchUp.roundNumber : finalRound;
  }, undefined);

  // a main or consolation structure with no rounds has no round to link from or to
  if (mainFinalRound === undefined || consolationFinalRound === undefined) return [];

  const fedRounds = roundsFed.map((roundNumber, i): RoundDrawLink => {
    const roundsFedIndex = roundsFed.indexOf(roundNumber);
    const feedProfile = roundsFedIndex % 2 ? TOP_DOWN : BOTTOM_UP;
    const sourceRoundNumber = 1 + i;

    return {
      linkType: LOSER,
      source: {
        roundNumber: sourceRoundNumber,
        structureId: mainStructure.structureId,
      },
      target: {
        feedProfile,
        roundNumber,
        structureId: consolationStructure.structureId,
      },
    };
  });

  const finalistsLink: RoundDrawLink = {
    linkType: WINNER,
    source: {
      roundNumber: consolationFinalRound,
      structureId: consolationStructure.structureId,
    },
    target: {
      feedProfile: TOP_DOWN,
      roundNumber: mainFinalRound,
      structureId: mainStructure.structureId,
    },
  };

  const deciderLinks: RoundDrawLink[] = [
    {
      linkType: WINNER,
      source: {
        roundNumber: mainFinalRound,
        structureId: mainStructure.structureId,
      },
      target: {
        feedProfile: TOP_DOWN,
        roundNumber: 1,
        structureId: deciderStructure.structureId,
      },
    },
    {
      linkType: LOSER,
      source: {
        roundNumber: mainFinalRound,
        structureId: mainStructure.structureId,
      },
      target: {
        feedProfile: TOP_DOWN,
        roundNumber: 1,
        structureId: deciderStructure.structureId,
      },
    },
  ];

  return [...fedRounds, finalistsLink, ...deciderLinks];
}
