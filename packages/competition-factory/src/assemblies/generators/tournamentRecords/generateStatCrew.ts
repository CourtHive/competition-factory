import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { resolveHomeParticipantId } from '@Query/matchUp/resolveHomeParticipantId';
import { getParticipants } from '@Query/participants/getParticipants';
import { definedAttributes } from '@Tools/definedAttributes';
import { formatDate } from '@Tools/dateTime';
import { jsonToXml } from './jsonToXml';

// constants
import { INVALID_MATCHUP, MATCHUP_NOT_FOUND } from '@Constants/errorConditionConstants';
import { EXPLICIT } from '@Constants/homeParticipantConstants';
import { TOURNAMENT_RECORD } from '@Constants/attributeConstants';
import { DOUBLES, SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/participantConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { unique } from '@Tools/arrays';

// types
import type { HydratedMatchUp, HydratedParticipant, HydratedSide } from '@Types/hydrated';
import type { Participant, Score, Tournament } from '@Types/tournamentTypes';

type GenerateStatCrewArgs = {
  tournamentRecord: Tournament;
  matchUpId?: string; // limits the output to this one TEAM matchUp (dual)
  drawId?: string; // limits the output to the TEAM matchUps of this draw
  [key: string]: unknown;
};

// one game per TEAM matchUp, carrying the matchUp it reports: StatCrew's <tngame> has no slot for a matchUpId
export type StatCrewGame = {
  matchUpId: string;
  eventId?: string;
  drawId?: string;
  /** the game as StatCrew's element tree (element and attribute names are StatCrew's), serialized as `xml` */
  json: StatCrewJson;
  xml: string;
};

export type StatCrewJson = { [element: string]: unknown };

export function generateStatCrew(params: GenerateStatCrewArgs) {
  const paramsCheck = checkRequiredParameters(params, [{ [TOURNAMENT_RECORD]: true }]);
  if (paramsCheck.error) return paramsCheck;

  const { tournamentRecord, matchUpId, drawId } = params;
  const { startDate, tournamentId, tournamentName } = tournamentRecord;

  const { participantMap, matchUps, mappedMatchUps } = getParticipants({
    withMatchUps: true,
    withEvents: true,
    tournamentRecord,
  });

  const teamParticipants = (tournamentRecord.participants ?? []).filter(
    (participant) => participant.participantType === TEAM,
  );
  const teamMatchUps = matchUps?.filter((matchUp) => matchUp.matchUpType === TEAM) ?? [];

  if (matchUpId) {
    const targetMatchUp = matchUps?.find((matchUp) => matchUp.matchUpId === matchUpId);
    if (!targetMatchUp || (drawId && targetMatchUp.drawId !== drawId)) return { error: MATCHUP_NOT_FOUND };
    if (targetMatchUp.matchUpType !== TEAM) return { error: INVALID_MATCHUP, info: 'matchUpId must be a TEAM matchUp' };
  }
  const isSelected = (matchUp: HydratedMatchUp) =>
    (!matchUpId || matchUp.matchUpId === matchUpId) && (!drawId || matchUp.drawId === drawId);
  const tieMatchUps =
    teamMatchUps?.reduce((t: HydratedMatchUp[], matchUp) => {
      const tieMatchUps = matchUp?.tieMatchUps ?? [];
      return tieMatchUps ? [...t, ...tieMatchUps] : tieMatchUps;
    }, []) ?? [];
  const singles = matchUps?.filter((matchUp) => matchUp.matchUpType === SINGLES) ?? [];
  const doubles = matchUps?.filter((matchUp) => matchUp.matchUpType === DOUBLES) ?? [];

  const allDuals = tieMatchUps.length === singles.length + doubles.length;
  const isDual = teamMatchUps.length === 1 && allDuals;
  // StatCrew's `tournament="Y"` marks a game played as part of a multi-team event rather than a stand-alone dual.
  // The record describes the event, so a selected matchUp keeps the flag of the record it belongs to
  const multiTeamEvent = teamMatchUps.length > 1 || teamParticipants.length > 2;
  const tournament = multiTeamEvent || !allDuals ? 'Y' : 'N';

  const attrs = {
    mappedMatchUps,
    participantMap,
    tournamentName,
    tournamentId,
    tournament,
    startDate,
  };

  const xmlResult: string[] = [];
  const jsonResult: StatCrewJson[] = [];
  const games: StatCrewGame[] = [];
  const addGame = ({ teamMatchUp, json, xml }: { teamMatchUp: HydratedMatchUp; json: StatCrewJson; xml: string }) => {
    const { matchUpId, eventId, drawId } = teamMatchUp;
    games.push({ matchUpId, eventId, drawId, json, xml });
    jsonResult.push(json);
    xmlResult.push(xml);
  };

  if (isDual) {
    const teamMatchUp = teamMatchUps[0];
    if (isSelected(teamMatchUp)) {
      const { json, xml } = getXml({
        tournamentRecord,
        teamParticipants,
        teamMatchUp,
        ...attrs,
        doubles,
        singles,
      });
      addGame({ teamMatchUp, json, xml });
    }
  } else {
    for (const teamMatchUp of teamMatchUps.filter(isSelected)) {
      const teamParticipantIds = teamMatchUp?.sides
        ?.map(({ participant }) => participant?.participantId)
        .filter(Boolean);
      if (teamParticipantIds?.length !== 2) continue;

      const teamParticipants = teamParticipantIds.map(
        (participantId) => participantId && participantMap?.[participantId]?.participant,
      );

      const { xml, json } = getXml({
        doubles: teamMatchUp.tieMatchUps?.filter((matchUp) => matchUp.matchUpType === DOUBLES),
        singles: teamMatchUp.tieMatchUps?.filter((matchUp) => matchUp.matchUpType === SINGLES),
        tournamentRecord,
        teamParticipants,
        teamMatchUp,
        ...attrs,
      });
      addGame({ teamMatchUp, json, xml });
    }
  }

  // `xml` and `json` stay index-aligned with `games` for existing consumers
  return { json: jsonResult, xml: xmlResult, games, ...SUCCESS };
}

/**
 * The home team of one team matchUp, for StatCrew's home/visitor and `neutralgame`.
 *
 * `resolveHomeParticipantId` decides, with one StatCrew-only rung kept so existing exports do not regress: a TEAM
 * carrying `participantRoleResponsibilities: ['Home']`. It sits directly AFTER the explicit
 * `homeParticipantId` and BEFORE the inferred signals (venue, host organisation): it is a statement the producer
 * made about the record, and a stated home beats an inferred one, but it is a property of the team rather than of
 * the matchUp, so a per-matchUp explicit home overrides it. Like every rung it counts only when exactly one team
 * carries it. With no home team the game is neutral; nothing falls back to a side.
 */
function getHomeTeamId({
  tournamentRecord,
  teamMatchUp,
  teamParticipants,
}: {
  tournamentRecord: Tournament;
  teamMatchUp?: HydratedMatchUp;
  teamParticipants: (Participant | undefined)[];
}): string | undefined {
  const result = teamMatchUp ? resolveHomeParticipantId({ tournamentRecord, matchUp: teamMatchUp }) : undefined;
  const resolved = result && 'basis' in result ? result : undefined;
  if (resolved?.basis === EXPLICIT) return resolved.homeParticipantId;

  const roleHomeTeams = teamParticipants?.filter((team) => team?.participantRoleResponsibilities?.includes('Home'));
  if (roleHomeTeams?.length === 1) return roleHomeTeams[0]!.participantId;

  return resolved?.homeParticipantId;
}

function getXml({
  tournamentRecord,
  teamParticipants,
  mappedMatchUps,
  participantMap,
  tournamentName,
  tournamentId,
  teamMatchUp,
  tournament,
  startDate,
  doubles,
  singles,
}) {
  const homeTeamId = getHomeTeamId({ tournamentRecord, teamMatchUp, teamParticipants });
  const homeTeam = homeTeamId ? teamParticipants?.find((team) => team?.participantId === homeTeamId) : undefined;
  // StatCrew always fills both the home and the visitor slot; at a neutral site (`neutralgame: 'Y'`) the slots are
  // positional only, the second team taking the home slot, and do not claim that either team is at home
  const awayTeams = teamParticipants?.filter((team) => team.participantId !== homeTeam?.participantId);
  const date = formatDate(startDate, '/', 'MDY');
  const homename = homeTeam?.participantName || awayTeams?.[1]?.participantName;
  const homeid = homeTeam?.participantId || awayTeams?.[1]?.participantId;
  const visname = awayTeams?.[0]?.participantName;
  const visid = awayTeams?.[0]?.participantId;

  const uniValues: Record<string, Record<string, number>> = {};
  // a tieMatchUp's side is played by the team on the same side of the team matchUp
  const sideTeams: Record<number, SideTeam | undefined> = Object.fromEntries(
    (teamMatchUp?.sides ?? []).map((side: HydratedSide) => {
      const participantId = side.participant?.participantId;
      const teamId = teamParticipants?.find((team) => team?.participantId === participantId)?.teamId;
      return [side.sideNumber, participantId ? { participantId, teamId } : undefined];
    }),
  );
  const teams = teamParticipants.map((teamParticipant) => ({
    team: { ...getTeam({ teamParticipant, teamMatchUp, uniValues, participantMap, mappedMatchUps, homeid }) },
  }));

  const json = definedAttributes({
    venue: {
      // 'N' is a truthy string: the name belongs only to a game played in a tournament
      tournamentname: tournament === 'Y' ? tournamentName : undefined,
      neutralgame: !homeTeam ? 'Y' : 'N',
      gameid: tournamentId,
      officials: {},
      tournament,
      rules: {},
      homename,
      visname,
      homeid,
      visid,
      date,
    },
    childArray: teams,
    singles_matches: singles?.map((matchUp: HydratedMatchUp) => mapMatchUp({ matchUp, homeid, uniValues, sideTeams })),
    doubles_matches: doubles?.map((matchUp: HydratedMatchUp) => mapMatchUp({ matchUp, homeid, uniValues, sideTeams })),
  });

  return { json, xml: jsonToXml({ json, tagName: 'tngame' }) };
}

/**
 * A player's team is read from their team membership; one who is no longer on a team roster (or a pair whose
 * players are on different teams) is reported for the team that played the side in this match, and has no roster
 * uniform number.
 */
type SideTeam = { participantId: string; teamId?: string };

type ParticipantAttributesArgs = {
  uniValues: Record<string, Record<string, number>>;
  participant?: HydratedParticipant;
  sideTeam?: SideTeam;
  homeid?: string;
};

function getParticipantAttibutes({ homeid, uniValues, participant, sideTeam }: ParticipantAttributesArgs) {
  if (!participant) return {};

  const pair = participant.individualParticipants?.length === 2;
  const pairTeamParticipantIds = pair
    ? unique(participant.individualParticipants?.map((p: HydratedParticipant) => p.teams?.[0]?.participantId))
    : [];
  const pairTeamIds = pair
    ? unique(participant.individualParticipants?.map((p: HydratedParticipant) => p.teams?.[0]?.teamId))
    : [];
  const teamParticipantId =
    (!pair && participant.teams?.[0]?.participantId) ||
    (pairTeamParticipantIds?.length === 1 && pairTeamParticipantIds[0]) ||
    sideTeam?.participantId ||
    undefined;
  const team =
    (!pair && participant.teams?.[0]?.teamId) ||
    (pairTeamIds?.length === 1 && pairTeamIds[0]) ||
    (teamParticipantId === sideTeam?.participantId && sideTeam?.teamId) ||
    teamParticipantId;
  const name = !pair ? participant.participantName : undefined;
  const name_1 = participant.individualParticipants?.[0]?.participantName;
  const name_2 = participant.individualParticipants?.[1]?.participantName;
  const vh = (homeid && teamParticipantId && (teamParticipantId === homeid ? 'H' : 'V')) || '';
  const teamUniValues: Record<string, number> = (teamParticipantId && uniValues[teamParticipantId]) || {};
  const uniOf = (participantId?: string) => (participantId ? teamUniValues[participantId] : undefined);
  const uni = !pair ? uniOf(participant.participantId) : undefined;
  const uni_1 = uniOf(participant.individualParticipants?.[0]?.participantId);
  const uni_2 = uniOf(participant.individualParticipants?.[1]?.participantId);
  return definedAttributes({ vh, uni, uni_1, uni_2, team, name, name_1, name_2 });
}

function getScoreAttributes({ sets, sideNumber }: { sets?: Score['sets']; sideNumber?: number }) {
  return Object.assign(
    {},
    ...(sets?.map((set) => {
      const { setNumber, side1Score, side2Score, side1TiebreakScore, side2TiebreakScore } = set;
      const setKey = `set_${setNumber}`;
      const tbKey = `tie_${setNumber}`;
      const setValue = sideNumber === 1 ? side1Score : side2Score;
      const tieValue = sideNumber === 1 ? side1TiebreakScore : side2TiebreakScore;
      return { [setKey]: setValue, [tbKey]: tieValue };
    }) ?? []),
  );
}

type PlayerRecord = { SINGLES: { w: number; l: number }; DOUBLES: { w: number; l: number } };

type RecordPlayersArgs = {
  playerRecords: Record<string, PlayerRecord>;
  tieMatchUp: HydratedMatchUp;
  sideNumber?: number;
  wl: 'w' | 'l';
};

function recordPlayers({ playerRecords, tieMatchUp, sideNumber, wl }: RecordPlayersArgs) {
  const side = tieMatchUp.sides?.find((tieSide) => tieSide.sideNumber === sideNumber);
  const individualIds = side?.participant?.individualParticipantIds ?? [side?.participant?.participantId];
  for (const individualId of individualIds.filter((id): id is string => !!id)) {
    playerRecords[individualId] ??= { SINGLES: { w: 0, l: 0 }, DOUBLES: { w: 0, l: 0 } };
    playerRecords[individualId][tieMatchUp.matchUpType as keyof PlayerRecord][wl] += 1;
  }
}

// A StatCrew <tngame> reports ONE team matchUp: the team's score, totals and player records all come from that
// matchUp's tieMatchUps, never from the team's other matchUps in the tournament.
function getTeam({ teamParticipant, teamMatchUp, participantMap, mappedMatchUps, homeid, uniValues }) {
  const { participantId: id, participantName: name } = teamParticipant;
  const vh = (homeid && (id === homeid ? 'H' : 'V')) || '';
  const teamMatchUps = participantMap?.[id]?.matchUps;
  const matchUpIds = teamMatchUp ? [teamMatchUp.matchUpId] : teamMatchUps && Object.keys(teamMatchUps);

  uniValues[id] = {};

  const winLoss = { SINGLES: { w: 0, l: 0 }, DOUBLES: { w: 0, l: 0 } };
  const playerRecords: Record<string, PlayerRecord> = {};
  const doubles: any = [];
  const singles: any = [];
  let calcScore = 0;

  for (const matchUpId of matchUpIds ?? []) {
    const matchUp = mappedMatchUps?.[matchUpId] ?? teamMatchUp;
    const sideNumber = matchUp.sides.find(
      ({ participant }: HydratedSide) => participant?.participantId === id,
    )?.sideNumber;
    const matchScore = matchUp.score?.sets?.[0]?.[`side${sideNumber}Score`] ?? 0;
    calcScore += matchScore;

    for (const tieMatchUp of matchUp.tieMatchUps ?? []) {
      const { matchUpType, winningSide } = tieMatchUp;
      const wl = (winningSide && (winningSide === sideNumber ? 'w' : 'l')) || '';
      if (wl) winLoss[matchUpType][wl] += 1;
      const won = wl === 'w' ? '1' : '0';
      const lost = wl === 'l' ? '1' : '0';

      if (wl) recordPlayers({ playerRecords, tieMatchUp, sideNumber, wl });

      if (matchUpType === SINGLES) {
        const pair = singles.length + 1;
        singles.push({ singles_pair: { pair, won, lost, tied: '0' } });
      } else if (matchUpType === DOUBLES) {
        const pair = doubles.length + 1;
        doubles.push({ doubles_pair: { pair, won, lost, tied: '0' } });
      }
    }
  }

  const totals = [
    { singles: { childArray: singles, won: winLoss.SINGLES.w, lost: winLoss.SINGLES.l } },
    { doubles: { childArray: doubles, won: winLoss.DOUBLES.w, lost: winLoss.DOUBLES.l } },
  ];

  const players: any = [];
  let playerIndex = 1;
  for (const individualParticipantId of teamParticipant.individualParticipantIds) {
    const mappedParticipant = participantMap?.[individualParticipantId];
    if (mappedParticipant) {
      const { participant } = mappedParticipant;
      const record = playerRecords[individualParticipantId];
      const doublesStats = { won: record?.DOUBLES.w ?? 0, lost: record?.DOUBLES.l ?? 0 };
      const singlesStats = { won: record?.SINGLES.w ?? 0, lost: record?.SINGLES.l ?? 0 };
      const { participantName: name, participantId } = participant;
      uniValues[id][participantId] = playerIndex;
      players.push({ player: { name, uni: playerIndex, singles: singlesStats, doubles: doublesStats } });
    }
    playerIndex += 1;
  }

  // the team score is the team matchUp's tally, which is 0 for a team that won no tieMatchUps
  const score = calcScore;

  return { vh, id, name, score, totals, childArray: players };
}

function mapMatchUp({
  sideTeams,
  matchUp,
  homeid,
  uniValues,
}: {
  sideTeams: Record<number, SideTeam | undefined>;
  matchUp: HydratedMatchUp;
  homeid?: string;
  uniValues: Record<string, Record<string, number>>;
}) {
  const { collectionPosition: match, orderOfFinish: order, matchUpType, sides } = matchUp ?? {};
  const childArray = sides?.map((side) => {
    const { sideNumber, participant } = side;
    const scoreAttributes = getScoreAttributes({ sets: matchUp.score?.sets, sideNumber });
    const scoreType = matchUpType === SINGLES ? 'singles_score' : 'doubles_score';
    const sideTeam = sideNumber ? sideTeams[sideNumber] : undefined;
    const participantAttributes = getParticipantAttibutes({ homeid, uniValues, participant, sideTeam });
    return { [scoreType]: { ...participantAttributes, ...scoreAttributes } };
  });

  const matchType = matchUpType === SINGLES ? 'singles_match' : 'doubles_match';
  return { [matchType]: { match, order, childArray } };
}
