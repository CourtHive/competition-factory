import { getTournamentRecord, setSubscriptions } from '@Global/state/globalState';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, expect, it } from 'vitest';

// constants
import { LADDER, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { INVALID_DRAW_POSITION } from '@Constants/errorConditionConstants';
import { ALTERNATE } from '@Constants/entryStatusConstants';
import { topicConstants } from '@Constants/topicConstants';

// A position writer given a drawPosition its structure does not have refuses it with a structured error before it
// reads anything that assumes an elimination structure: no throw, the record unchanged, no notices. A LADDER has no
// matchUps to list its seats, which is where a removal used to throw.

let notices: string[] = [];
afterEach(() => setSubscriptions({ subscriptions: {} }));

const recordCopy = () => structuredClone(getTournamentRecord(tournamentEngine.getTournamentId()));

const WRITERS: [string, object][] = [
  ['removeDrawPositionAssignment', {}],
  ['withdrawParticipantAtDrawPosition', {}],
  ['removeDrawPositionAssignment', { replaceWithBye: true }],
  ['assignDrawPositionBye', {}],
];

it.each([LADDER, SINGLE_ELIMINATION])(
  '%s: a position writer refuses a drawPosition not in the structure',
  (drawType) => {
    const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType, drawId: 'd', drawSize: 8 }],
      setState: true,
      nonRandom: 174,
    });
    const structureId = tournamentRecord.events[0].drawDefinitions[0].structures[0].structureId;

    for (const [method, extra] of WRITERS) {
      const before = recordCopy();
      notices = [];
      const subscriptions = Object.fromEntries(
        Object.values(topicConstants).map((topic) => [topic, () => notices.push(topic)]),
      );
      setSubscriptions({ subscriptions });

      const engine: any = tournamentEngine.devContext(true);
      let result: any;
      expect(() => {
        result = engine[method]({ drawId: 'd', structureId, drawPosition: 100174, ...extra });
      }, method).not.toThrow();
      expect(result.error, method).toEqual(INVALID_DRAW_POSITION);
      expect(recordCopy(), method).toEqual(before);
      expect(notices, method).toEqual([]);
    }
  },
);

// the participant placements refuse the seat too; on a LADDER they name it ERR_INVALID_MATCHUP rather than
// ERR_INVALID_DRAW_POSITION, so the code is not pinned here, only that they refuse without writing
const PLACEMENTS: [string, string][] = [
  ['alternateDrawPositionAssignment', 'alternateParticipantId'],
  ['luckyLoserDrawPositionAssignment', 'luckyLoserParticipantId'],
  ['qualifierDrawPositionAssignment', 'qualifyingParticipantId'],
  ['assignDrawPosition', 'participantId'],
];

it.each([LADDER, SINGLE_ELIMINATION])(
  '%s: a participant placement refuses a drawPosition not in the structure',
  (drawType) => {
    const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawType, drawId: 'd', drawSize: 8, alternatesCount: 2 }],
      setState: true,
      nonRandom: 174,
    });
    const structureId = tournamentRecord.events[0].drawDefinitions[0].structures[0].structureId;
    const alternate = tournamentRecord.events[0].entries.find((entry) => entry.entryStatus === ALTERNATE);
    expect(alternate).toBeDefined();

    for (const [method, attribute] of PLACEMENTS) {
      const before = recordCopy();
      notices = [];
      const subscriptions = Object.fromEntries(
        Object.values(topicConstants).map((topic) => [topic, () => notices.push(topic)]),
      );
      setSubscriptions({ subscriptions });

      const engine: any = tournamentEngine.devContext(true);
      let result: any;
      expect(() => {
        result = engine[method]({
          drawId: 'd',
          structureId,
          drawPosition: 100174,
          [attribute]: alternate.participantId,
        });
      }, method).not.toThrow();
      expect(result.error, method).toBeDefined();
      expect(recordCopy(), method).toEqual(before);
      expect(notices, method).toEqual([]);
    }
  },
);
