import type { FinishingPosition } from '@Query/standings/standingsTypes';
import type { Side, TallyResult } from '@Types/tournamentTypes';
import type { TallyReportEntry } from './tallyParticipantResults';

type ParticipantNames = Record<string, string | undefined>;
type ReportStep = TallyReportEntry & {
  groups?: Record<string, string[]>;
  excludedDirectives?: { attribute?: string }[];
};

function addExplanation(
  step: ReportStep,
  participants: ParticipantNames,
  readable: string[],
  floatSort: (a: string, b: string) => number,
) {
  if (!step.groups) return;

  Object.keys(step.groups)
    .sort(floatSort)
    .forEach((key) => {
      const participantNames = step.groups![key].map((participantId) => participants[participantId]).join(', ');
      const explanation = `${key} ${step.attribute}: ${participantNames}`;
      readable.push(explanation);
    });
}

function processReportStep(step: ReportStep, i: number, participants: ParticipantNames, readable: string[]) {
  if (step.excludedDirectives?.length) {
    const attributes = step.excludedDirectives.map(({ attribute }) => attribute).join(', ');
    // TODO(B10): A single excluded directive named "wins" is reported as four because this counts characters.
    const note = `${attributes.length} directives were excluded due to participants limit}`;
    readable.push(note);
    const excluded = `Excluded: ${attributes}`;
    readable.push(excluded);
  } else {
    const floatSort = (a: string, b: string) =>
      Number.parseFloat(step.reversed ? a : b) - Number.parseFloat(step.reversed ? b : a);

    const participantsCount = step.groups
      ? Object.values(step.groups).flat(Infinity).length
      : (step.participantIds?.length ?? 0);

    const reversed = step.reversed ? ' in reverse order' : '';
    const action = step.groups ? 'grouped' : 'separated';
    const description = `Step ${i + 1}: ${participantsCount} particiants were ${action}${reversed} by ${
      step.attribute
    }`;
    readable.push(description);

    if (step.idsFilter) {
      const note = `${step.attribute} was calculated considering ONLY TIED PARTICIPANTS`;
      readable.push(note);
    }

    addExplanation(step, participants, readable, floatSort);
  }
  readable.push('----------------------');
}

export function getTallyReport({ matchUps, order, report }) {
  const participants: ParticipantNames = {};

  matchUps.forEach(({ sides }) => {
    // TODO(B10): An unplayed stored matchUp may omit sides and throw while the readable report is built.
    sides.forEach((side: Side) => {
      if (side.participantId && side.participant) {
        participants[side.participantId] = side.participant.participantName;
      }
    });
  });

  const readable: string[] = [];

  if (Array.isArray(report)) {
    report.forEach((step, i) => {
      processReportStep(step, i, participants, readable);
    });
  }

  readable.push('Final Order:');
  order.forEach((orderEntry: FinishingPosition & Pick<TallyResult, 'provisionalOrder'>) => {
    const { participantId, resolved } = orderEntry;
    const pOrder = orderEntry.groupOrder || orderEntry.provisionalOrder;
    readable.push(`${pOrder}: ${participants[participantId]} => resolved: ${!!resolved}`);
  });

  return readable.join('\r\n');
}
