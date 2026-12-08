import { eventGeneratesOwnParticipants } from './eventGeneratesOwnParticipants';
import tieFormatDefaults from '@Helpers/tieFormats/tieFormatDefaults';
import { processTieFormat } from './processTieFormat';
import { coercedGender } from '@Helpers/coercedGender';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants
import type { MockDrawProfile, MockEventProfile, MockParticipantsProfile } from '@Types/mocksTypes';
import { FEMALE, MIXED, OTHER, MALE, ANY } from '@Constants/genderConstants';
import { INDIVIDUAL, PAIR } from '@Constants/participantConstants';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { DOUBLES, TEAM } from '@Constants/eventConstants';

type GetParticipantsCountArgs = {
  participantsProfile?: MockParticipantsProfile;
  eventProfiles?: MockEventProfile[];
  drawProfiles?: MockDrawProfile[];
};

export function getParticipantsCount({ participantsProfile, eventProfiles, drawProfiles }: GetParticipantsCountArgs) {
  let { participantsCount, participantType = INDIVIDUAL } = participantsProfile ?? {};
  const specifiedParicipantsCount = participantsCount || 0; // capture this to ensure calculated participantsCount is not below

  // keyed by canonical gender; a gender outside the gender vocabulary is refused
  let unrecognisedGender: string | undefined;
  const gendersCount: Record<string, number> = {
    [FEMALE]: 0,
    [MIXED]: 0,
    [OTHER]: 0,
    [MALE]: 0,
    [ANY]: 0,
  };
  // the most of each gender any TEAM draw's tieFormat needs on ONE team; the pool must hold that many per team
  const teamGenders = { [MALE]: 0, [FEMALE]: 0 };
  let largestDoublesDraw = 0,
    largestSinglesDraw = 0,
    largestTeamSize = 0,
    largestTeamDraw = 0,
    uniqueParticipantsCount = 0;

  const countGender = (gender: string | undefined, count: number) => {
    if (!gender) return;
    const canonical = coercedGender(gender) as string;
    if (canonical === OTHER) unrecognisedGender ??= gender;
    else gendersCount[canonical] += count;
  };

  const processDrawProfile = ({
    alternatesCount = 0,
    uniqueParticipants,
    drawSize = 0,
    eventType,
    tieFormat,
    category,
    gender,
    stage,
  }: MockDrawProfile) => {
    const isDoubles = eventType === DOUBLES;
    const isTeam = eventType === TEAM;
    // `gender: ANY` is a sentinel for "no gender constraint" — treat it the
    // same as an unset gender so it doesn't trigger per-draw unique-pool
    // synthesis on top of any caller-supplied participantsProfile.
    const requiresUniqueParticipants = Boolean(
      uniqueParticipants || stage === QUALIFYING || category || (gender && gender !== ANY),
    );

    if (isTeam) {
      largestTeamDraw = Math.max(largestTeamDraw, drawSize + alternatesCount);

      // a copy: counting mints ids onto the collections it reads, and the profile's tieFormat is the caller's object
      tieFormat = typeof tieFormat === 'object' ? makeDeepCopy(tieFormat, false, true) : tieFormatDefaults();

      const { teamSize, maxDoublesDraw, maxSinglesDraw, genders } = processTieFormat({
        alternatesCount,
        tieFormat,
        drawSize,
      });
      largestTeamSize = Math.max(largestTeamSize, teamSize);
      largestSinglesDraw = Math.max(largestSinglesDraw, maxSinglesDraw);
      if (!requiresUniqueParticipants) {
        largestDoublesDraw = Math.max(largestDoublesDraw, maxDoublesDraw);
      }
      teamGenders[MALE] = Math.max(teamGenders[MALE], genders[MALE] ?? 0);
      teamGenders[FEMALE] = Math.max(teamGenders[FEMALE], genders[FEMALE] ?? 0);
    } else if (isDoubles) {
      if (requiresUniqueParticipants) {
        const additionalParticipantsCount = (drawSize + alternatesCount) * 2;
        uniqueParticipantsCount += additionalParticipantsCount;
        countGender(gender, additionalParticipantsCount);
      } else if (drawSize + alternatesCount && drawSize + alternatesCount > largestDoublesDraw) {
        largestDoublesDraw = drawSize + alternatesCount;
      }
    } else if (requiresUniqueParticipants) {
      const additionalParticipantsCount = drawSize + alternatesCount;
      countGender(gender, additionalParticipantsCount);
      uniqueParticipantsCount += additionalParticipantsCount;
    } else if (drawSize && drawSize > largestSinglesDraw) {
      largestSinglesDraw = drawSize + alternatesCount;
    }
  };

  eventProfiles?.forEach((eventProfile) => {
    const { tieFormat: eventTieFormat, drawProfiles, eventType, category, gender } = eventProfile;

    if (drawProfiles) {
      // an event that generates its own participants is not drawn from the tournament pool
      const eventUniqueParticipants = eventGeneratesOwnParticipants(eventProfile);
      for (const drawProfile of drawProfiles) {
        const { tieFormat } = drawProfile;

        processDrawProfile({
          ...drawProfile,
          uniqueParticipants: drawProfile.uniqueParticipants || eventUniqueParticipants,
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value falls through, as before
          tieFormat: tieFormat || eventTieFormat,
          eventType,
          category,
          gender,
        });
      }
    } else {
      /*
       * if (category) categories.push(category);
       */
    }
  });

  if (Array.isArray(drawProfiles)) {
    for (const drawProfile of drawProfiles) {
      // the generator takes `matchUpType` for `eventType`, so the count must too: a DOUBLES draw named by
      // matchUpType was sized for individuals, not PAIRs (M17, 2026-10-17)
      processDrawProfile({ ...drawProfile, eventType: drawProfile?.eventType ?? drawProfile?.matchUpType });
    }
  }
  // a team is never smaller than its gendered minimum (3 men's singles and 2 mixed pairs need 5, though the format's
  // largest line asks 4) — the per-draw path applies the same floor for teamGenders
  largestTeamSize = Math.max(largestTeamSize, teamGenders[MALE] + teamGenders[FEMALE]);
  // every pooled team is dealt its gendered minimum, so the pool holds it once per team (it held it once in all)
  gendersCount[MALE] += teamGenders[MALE] * largestTeamDraw;
  gendersCount[FEMALE] += teamGenders[FEMALE] * largestTeamDraw;

  const individualCompetitorsCount = Math.max(
    largestTeamDraw * largestTeamSize,
    largestDoublesDraw * 2,
    largestSinglesDraw,
  );

  if (largestDoublesDraw) participantType = PAIR;
  if ((participantsCount || specifiedParicipantsCount) < individualCompetitorsCount)
    participantsCount = individualCompetitorsCount;

  if (participantsCount && largestDoublesDraw && [PAIR, TEAM].includes(participantType)) {
    // if we are generating PAIRs or TEAMs...
    if (largestSinglesDraw && Math.floor(largestSinglesDraw / 2) > largestDoublesDraw) {
      // if the half the singles draw is still larger than doubles draw
      participantsCount = Math.floor(largestSinglesDraw / 2);
    } else if (!largestSinglesDraw || largestDoublesDraw * 2 >= largestSinglesDraw) {
      // otherwise participantsCount can be cut in half
      participantsCount = Math.ceil(participantsCount / 2);
    }
  }

  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- only an absent count is replaced, as before
  if (participantsCount === undefined) {
    participantsCount = !eventProfiles?.length && !drawProfiles?.length ? 32 : 0;
  }
  if (participantsCount < specifiedParicipantsCount) participantsCount = specifiedParicipantsCount;

  if (unrecognisedGender) return { error: INVALID_VALUES, context: { gender: unrecognisedGender } };

  return {
    uniqueParticipantsCount,
    participantsCount,
    largestTeamDraw,
    largestTeamSize,
    participantType,
    gendersCount,
    teamGenders,
  };
}
