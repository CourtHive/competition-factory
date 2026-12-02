import { normalizePenaltyType } from '@Query/participants/normalizePenaltyType';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { PenaltyTypeEnum } from '@Types/tournamentTypes';
import {
  penaltyConstants,
  EQUIPMENT_VIOLATION,
  FAILURE_TO_SIGN_IN,
  BALL_ABUSE,
  TIME_VIOLATION,
  AUDIBLE_OBSCENITY,
  VISIBLE_OBSCENITY,
  FAILURE_TO_SIGN_OUT,
} from '@Constants/penaltyConstants';

/**
 * Two penalty types were published misspelled, EQUIMENT_VIOLATION and FAILUIRE_TO_SIGN_IN. 8.0.0 removes them from
 * the enum, the CODES schema and `penaltyConstants`, and a write refuses them. A stored one is still read as the
 * correct code, and `migrateTournamentRecord` rewrites it.
 */
it('only the correct spellings exist', () => {
  expect(PenaltyTypeEnum.EQUIPMENT_VIOLATION).toEqual(EQUIPMENT_VIOLATION);
  expect(PenaltyTypeEnum.FAILURE_TO_SIGN_IN).toEqual(FAILURE_TO_SIGN_IN);
  expect('EQUIMENT_VIOLATION' in PenaltyTypeEnum).toEqual(false);
  expect('FAILUIRE_TO_SIGN_IN' in PenaltyTypeEnum).toEqual(false);
  expect('EQUIMENT_VIOLATION' in penaltyConstants).toEqual(false);
  expect('FAILUIRE_TO_SIGN_IN' in penaltyConstants).toEqual(false);
});

it('reads the two misspelled codes as the correct ones, and leaves a correct code alone', () => {
  expect(normalizePenaltyType('EQUIMENT_VIOLATION')).toEqual(EQUIPMENT_VIOLATION);
  expect(normalizePenaltyType('FAILUIRE_TO_SIGN_IN')).toEqual(FAILURE_TO_SIGN_IN);
  expect(normalizePenaltyType(BALL_ABUSE)).toEqual(BALL_ABUSE);
  expect(normalizePenaltyType(undefined)).toBeUndefined();
});

it('a penalty added or modified with a misspelled type is refused', () => {
  mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 2 }, setState: true });
  const participantIds = tournamentEngine.getParticipants().participants.map((p: any) => p.participantId);

  let result: any = tournamentEngine.addPenalty({
    penaltyType: 'EQUIMENT_VIOLATION' as any,
    participantIds: [participantIds[0]],
    penaltyCode: 'EV',
  });
  expect(result.error).toEqual(INVALID_VALUES);
  expect(result.context).toEqual({ penaltyType: 'EQUIMENT_VIOLATION', code: EQUIPMENT_VIOLATION });
  expect(tournamentEngine.getTournamentPenalties().penalties).toEqual([]);

  result = tournamentEngine.addPenalty({
    penaltyType: EQUIPMENT_VIOLATION,
    participantIds: [participantIds[0]],
    penaltyCode: 'EV',
  });
  expect(result.success).toEqual(true);
  const { penaltyId } = result;

  result = tournamentEngine.modifyPenalty({ penaltyId, modifications: { penaltyType: 'FAILUIRE_TO_SIGN_IN' } });
  expect(result.error).toEqual(INVALID_VALUES);
  expect(result.context).toEqual({ penaltyType: 'FAILUIRE_TO_SIGN_IN', code: FAILURE_TO_SIGN_IN });
  const stored = tournamentEngine.getTournamentPenalties().penalties.find((p: any) => p.penaltyId === penaltyId);
  expect(stored.penaltyType).toEqual(EQUIPMENT_VIOLATION);

  result = tournamentEngine.modifyPenalty({ penaltyId, modifications: { penaltyType: FAILURE_TO_SIGN_IN } });
  expect(result.success).toEqual(true);
});

/**
 * Two DISPLAY LABELS of `penaltyConstants` were misspelled too, and callers stored a label as `penaltyType`.
 * Since 8.0.0 a write refuses them; a stored one reads as its code.
 */
it('the two misspelled penalty labels are refused on write and read as their codes', () => {
  expect(normalizePenaltyType('Unsportmanlike Conduct')).toEqual(PenaltyTypeEnum.UNSPORTSMANLIKE_CONDUCT);
  expect(normalizePenaltyType('Puncuality')).toEqual(PenaltyTypeEnum.PUNCTUALITY);

  mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 2 }, setState: true });
  const participantIds = tournamentEngine.getParticipants().participants.map((p: any) => p.participantId);

  let result: any = tournamentEngine.addPenalty({
    penaltyType: 'Unsportmanlike Conduct' as any,
    participantIds: [participantIds[0]],
  });
  expect(result.error).toEqual(INVALID_VALUES);

  result = tournamentEngine.addPenalty({
    penaltyType: penaltyConstants.UNSPORTSMANLIKE_CONDUCT,
    participantIds: [participantIds[0]],
  });
  expect(result.success).toEqual(true);
  result = tournamentEngine.modifyPenalty({
    penaltyId: result.penaltyId,
    modifications: { penaltyType: 'Puncuality' },
  });
  expect(result.error).toEqual(INVALID_VALUES);
});

/**
 * `PenaltyTypeEnum` is the canonical penalty vocabulary. The legacy TMX vocabulary carried in
 * `@courthive/i18n` named four code-of-conduct offences it lacked; they are codes now, so every consumer label can
 * be keyed by an enum code.
 */
it('the code-of-conduct offences of the legacy vocabulary are penalty types', () => {
  for (const code of [TIME_VIOLATION, AUDIBLE_OBSCENITY, VISIBLE_OBSCENITY, FAILURE_TO_SIGN_OUT]) {
    expect(PenaltyTypeEnum[code]).toEqual(code);
    expect(penaltyConstants[code]).toBeDefined();
  }

  mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 2 }, setState: true });
  const participantIds = tournamentEngine.getParticipants().participants.map((p: any) => p.participantId);
  const result: any = tournamentEngine.addPenalty({
    penaltyType: PenaltyTypeEnum.TIME_VIOLATION,
    participantIds: [participantIds[0]],
  });
  expect(result.success).toEqual(true);
});
