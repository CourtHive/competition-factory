import { orderParticipants } from '@Query/standings/orderParticipants';
import { buildParticipantResults } from './getParticipantResults';
import { fromV1 } from '@Query/standings/fromV1';
import { getResultsArray } from './getGroups';

import type { RoundRobinTallyPolicy } from '@Types/roundRobinTallyPolicy';
import type { ParticipantTally } from '@Query/standings/standingsTypes';
import type { GroupingInputs } from '@Query/standings/orderParticipants';
import type { MatchUp, TallyResult } from '@Types/tournamentTypes';

/*
Round Robin group tally logic by default implements the following guidelines:

The participant who wins the most matches is the winner.
If two players are tied, then the winner of their head-to-head match is the winner.

If three or more players are tied, tie are broken as follows:
• The head-to-head win-loss record in matches involving just the tied players;
• The participant with the highest percentage of sets won of all sets completed;
• The head-to-head win-loss record in matches involving the players who remain tied;
• The participant with the highest percentage of games won of all games completed;
• The head-to-head win-loss record in matches involving the players who remain tied;
• The participant with the highest percentage of sets won of sets completed among players in the group under consideration;
• The head-to-head win-loss record in matches involving the players who remain tied;
• The participant with the highest percentage of games won of games completed among the players under consideration; and
• The head-to-head win-loss record in matches involving the players who remain tied.

After initial separation of participants by `matchUpsWon`,
the implementation is configurable by supplying an array of `tallyDirectives` in the `tallyPolicy`.

The ordering itself is the standings engine's (`@Query/standings/orderParticipants`), reading the tally policy through
`fromV1`; this module keeps what is v1-specific to a round-robin group: the completion rule and the GEMscore.
*/

// defines offsets for generating large integer for comparison
const GEMScoreValueMap = {
  matchUpsPct: 20,
  tieMatchUpsPct: 16,
  pointsPct: 4,
  gamesPct: 8,
  setsPct: 12,
};

type CompletionInput = {
  participantResults: Record<string, ParticipantTally & Pick<TallyResult, keyof typeof GEMScoreValueMap>>;
  participantsCount: number;
  expectedResults?: Record<string, number>;
};

type GroupOrderArgs = GroupingInputs &
  CompletionInput & {
    tallyPolicy?: RoundRobinTallyPolicy & {
      crossGroup?: { attribute: string; reversed?: boolean }[];
      GEMscore?: string[];
    };
    externalValues?: Record<string, Record<string, number>>;
    matchUps: (MatchUp & { structureId?: string })[];
    subOrderMap?: Record<string, number>;
    requireCompletion?: boolean;
    matchUpFormat?: string;
  };

export function getGroupOrder(params: GroupOrderArgs) {
  const {
    requireCompletion = true, // no order is provided unless all opponents have completed their matchUps
    participantResults, // { participantId: { matchUpsWon, matchUpsLost, matchUpsCancelled, ... } }
    matchUpFormat,
    subOrderMap,
    tallyPolicy, // array of attributes to use for tie-breaking
    externalValues, // values from outside the results, read by `external` directives
    participantSets, // caller sets read by `recordVsSet` directives
    groupRanks, // places in each grouping's own table, read by `preReduce` and `groupLeader`
    groupings, // named groupings of participants (divisions), read by `preReduce` and the grouping measures
    matchUps,
  } = params;

  // if not all opponents have completed their matchUps, no orders are assigned
  if (requireCompletion && !isComplete(params)) {
    return {};
  }

  const { groupOrder, report } = orderParticipants({
    recalculate: ({ participantIds, groupingTotal }) =>
      buildParticipantResults({ participantIds, groupingTotal, matchUpFormat, tallyPolicy, matchUps }),
    policy: fromV1(tallyPolicy),
    // the first call orders a complete group; the provisional rerun passes requireCompletion: false
    phase: requireCompletion ? 'FINAL' : 'PROVISIONAL',
    lotSeed: matchUps?.[0]?.structureId,
    participantSets,
    externalValues,
    groupRanks,
    groupings,
    participantResults,
    subOrderMap,
  });

  // crossGroup (K7): the values a best-finisher comparison across groups reads, in order, higher first. Computed here,
  // where the tally policy is resolved, because the cross-group selection sees only the stored tallies
  const crossGroup = Array.isArray(tallyPolicy?.crossGroup) ? tallyPolicy.crossGroup : undefined;
  for (const finishingPosition of groupOrder) {
    const results = participantResults[finishingPosition.participantId];
    finishingPosition.GEMscore = getRatioHash(results);
    if (crossGroup) {
      finishingPosition.crossGroupValues = crossGroup.map(
        ({ attribute, reversed }) => (reversed ? -1 : 1) * Number(results[attribute] ?? 0),
      );
    }
  }

  return { groupOrder, report };

  // NOTE: TallyPolicy.GEMscore could be an object instead of an array of attributes
  // which would allow for custom valueMaps... or valueMap could use index as multiplier
  function getRatioHash(result: Pick<TallyResult, keyof typeof GEMScoreValueMap>) {
    const attributes = Array.isArray(tallyPolicy?.GEMscore)
      ? Object.keys(GEMScoreValueMap).filter((attribute) => (tallyPolicy.GEMscore as string[]).includes(attribute))
      : Object.keys(GEMScoreValueMap);

    const attributeValues = attributes.map(
      (attribute) =>
        (result[attribute as keyof typeof GEMScoreValueMap] || 0) *
        Math.pow(10, GEMScoreValueMap[attribute].toFixed(3)),
    );

    return attributeValues.reduce((a, b) => a + b, 0);
  }
}

/**
 * Every participant has a result for every meeting they are expected to have (K2: `expectedResults`, one per counted
 * meeting). Without it, v1's rule: participantsCount - 1 results each, which a double round robin never meets.
 */
function isComplete({ participantResults, participantsCount, expectedResults }: CompletionInput) {
  const resultsArray = getResultsArray({ participantResults });
  const participantsFinished = resultsArray.filter((r) => {
    const results =
      r.results.matchUpsWon + r.results.matchUpsLost + (r.results.matchUpsDrawn ?? 0) + r.results.matchUpsCancelled;
    return results === (expectedResults ? expectedResults[r.participantId] : participantsCount - 1);
  });
  if (!expectedResults) return participantsCount === participantsFinished.length;
  // a participant expected to have results but absent from the ledger has none yet: it is unfinished, so the group is
  // not complete however many of the others have finished
  const expectedAbsent = Object.keys(expectedResults).some(
    (participantId) => expectedResults[participantId] && !participantResults[participantId],
  );
  return !expectedAbsent && resultsArray.length === participantsFinished.length;
}
