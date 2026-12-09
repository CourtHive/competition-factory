import { createTeamsFromParticipantAttributes } from '@Mutate/participants/createTeamsFromAttributes';
import { getParticipantId } from '@Functions/global/extractors';
import { generatePooledParticipants, individualParticipantsCountOf } from './generateParticipants';
import { countedGenders } from './generatePersons';
import { getParticipantsCount } from './getParticipantsCount';
import { addParticipantsRecorded, storedParticipants } from './recordedWrites';
import { generateRange } from '@Tools/arrays';

// constants and types
import type { MockDrawProfile, MockEventProfile, MockParticipantsProfile } from '@Types/mocksTypes';
import { INDIVIDUAL, TEAM } from '@Constants/participantConstants';
import { Participant, Tournament } from '@Types/tournamentTypes';
import { FEMALE, MALE } from '@Constants/genderConstants';
import { COMPETITOR } from '@Constants/participantRoles';
import { genParticipantId } from './genParticipantId';
import { SUCCESS } from '@Constants/resultConstants';
import type { ResultType } from '@Types/factoryTypes';

type AddTournamentParticipantsArgs = {
  participantsProfile?: MockParticipantsProfile;
  tournamentRecord: Tournament;
  random?: () => number;
  eventProfiles?: MockEventProfile[];
  drawProfiles?: MockDrawProfile[];
  startDate?: string;
  uuids?: string[];
};
/**
 * A draw's or event's gender overrides the tournament-level sex. The persons that gender was counted for are generated
 * by the gendered draw or event itself, never drawn from the shared pool, so the pool holds only the tournament's sex,
 * beside the persons of the other sex that pooled TEAM draws are dealt (`pooledGenders`). The counts sum to the pool's
 * size: summed past it, the persons were shuffled and cut back to size, dropping persons of either sex at random. Only
 * a sex and counts given together by the caller at one level are a contradiction (refused by generatePersons).
 */
function overriddenSex<T extends Parameters<typeof generatePooledParticipants>[0]>(
  profile: T,
  pooledGenders: Record<string, number>,
): T {
  const { sex, gendersCount } = profile;
  const other = (sex === MALE && FEMALE) || (sex === FEMALE && MALE) || undefined;
  if (!other || !gendersCount?.[other]) return profile;
  const count = Math.max(individualParticipantsCountOf(profile), 1);
  const pooledOther = Math.min(pooledGenders[other] ?? 0, count);
  return {
    ...profile,
    sex: undefined,
    gendersCount: countedGenders({ [other]: pooledOther, [sex as string]: count - pooledOther }),
  };
}

export function addTournamentParticipants({
  participantsProfile,
  tournamentRecord,
  eventProfiles,
  drawProfiles,
  startDate,
  random,
  uuids,
}: AddTournamentParticipantsArgs): ResultType & { addedCount?: number } {
  if (participantsProfile?.participantsCount === 0) return { addedCount: 0, ...SUCCESS };

  const counted = getParticipantsCount({ participantsProfile, eventProfiles, drawProfiles });
  if (counted.error) return counted;
  const { participantsCount, participantType, largestTeamDraw, largestTeamSize, gendersCount, teamGenders } = counted;

  const teamKey = participantsProfile?.teamKey;
  // the profile's own pool, then the call's (an undefined top-level `uuids` replaced the profile's)
  const idPool = participantsProfile?.uuids ?? uuids;

  const generationProfile = {
    consideredDate: startDate,
    consideredEndDate: tournamentRecord?.endDate,
    ...participantsProfile,
    participantsCount,
    participantType,
    uuids: idPool,
    // a gender tallied at 0 was not requested; an explicit 0 would ask for none of it
    gendersCount: gendersCount && countedGenders(gendersCount),
    random,
  };
  // the persons of each sex the pooled TEAM draws are dealt: every team its gendered minimum
  const pooledGenders = {
    [MALE]: teamGenders[MALE] * largestTeamDraw,
    [FEMALE]: teamGenders[FEMALE] * largestTeamDraw,
  };
  const generated = generatePooledParticipants(overriddenSex(generationProfile, pooledGenders));
  if (generated.error) return generated;
  const generatedParticipants = generated.participants as Participant[];

  let addedCount = 0;
  let result = addParticipantsRecorded({ tournamentRecord, participants: generatedParticipants });
  if (result.error) return result;
  // the participants as stored (addParticipants stores normalized copies): teams are dealt by their normalized sex
  const participants = storedParticipants(tournamentRecord, generatedParticipants);
  addedCount += result.addedCount!;

  if (teamKey) {
    // the teams are built, then added as a client adds participants: the build writes nothing itself
    const built = createTeamsFromParticipantAttributes({
      tournamentRecord,
      ...teamKey,
      addParticipants: false,
    });
    if (built.error) return built;
    const teams = 'newParticipants' in built ? built.newParticipants : [];
    const result = addParticipantsRecorded({ tournamentRecord, participants: teams });
    if (result.error) return result;
  }

  // generate Team participants: each team is dealt the men and women its tieFormat's gendered collections need, then
  // filled to size from whoever is left, in order. Dealt in order alone, a team could lack a gender its lines need.
  const individuals = participants.filter(({ participantType }) => participantType === INDIVIDUAL);
  const ofSex = (sex: string) => individuals.filter(({ person }) => person?.sex === sex).map(getParticipantId);
  const queues = { [MALE]: ofSex(MALE), [FEMALE]: ofSex(FEMALE) };
  const dealt = new Set<string>();
  const take = (ids: string[], count: number) => {
    const taken = ids.filter((id) => !dealt.has(id)).slice(0, count);
    taken.forEach((id) => dealt.add(id));
    return taken;
  };
  // two passes: every team's gendered minimum first, then the fill to size, so an early team's fill cannot use up the
  // men or women a later team needs
  const teamMembers = generateRange(0, largestTeamDraw).map(() => [
    ...take(queues[MALE], teamGenders[MALE]),
    ...take(queues[FEMALE], teamGenders[FEMALE]),
  ]);
  const everyone = individuals.map(getParticipantId);
  teamMembers.forEach((members) => members.push(...take(everyone, largestTeamSize - members.length)));
  const idPrefix = participantsProfile?.idPrefix ? `${TEAM}-${participantsProfile.idPrefix}` : undefined;
  const teamParticipants: Participant[] = generateRange(0, largestTeamDraw).map((teamIndex) => {
    const individualParticipantIds = teamMembers[teamIndex];
    const participantId = genParticipantId({
      index: teamIndex,
      participantType,
      uuids: idPool,
      idPrefix,
      random,
    });

    return {
      participantName: `Team ${teamIndex + 1}`,
      participantRole: COMPETITOR,
      individualParticipantIds,
      participantType: TEAM,
      participantId,
    };
  });

  result = addParticipantsRecorded({
    participants: teamParticipants,
    tournamentRecord,
  });
  if (result.error) return result;
  addedCount += result.addedCount!;

  return { addedCount, ...SUCCESS };
}
