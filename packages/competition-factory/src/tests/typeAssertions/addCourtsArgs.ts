import type { AddCourtsArgs } from '@Mutate/venues/addCourt';
import type { Tournament } from '@Types/tournamentTypes';

/**
 * `venueAbbreviationRoot` is a flag, as documented: courts are named from the venue's own `venueAbbreviation`. It was
 * typed `string` while only its truthiness was read, so a typed caller had to pass a string that was never used.
 * Found by a documentation check. Checked by tsc.
 */
export function addCourtsArgsCompileChecks(tournamentRecord: Tournament) {
  const args: AddCourtsArgs = { tournamentRecord, venueId: 'venue', dates: [], venueAbbreviationRoot: true };
  // @ts-expect-error the abbreviation is read from the venue, not passed
  const stringRoot: AddCourtsArgs = { tournamentRecord, venueId: 'venue', dates: [], venueAbbreviationRoot: 'TST' };
  return [args, stringRoot];
}
