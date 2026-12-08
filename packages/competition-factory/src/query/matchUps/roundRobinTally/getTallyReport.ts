import type { FinishingPosition } from '@Query/standings/standingsTypes';
import type { TallyReportEntry } from './tallyParticipantResults';
import type { TallyResult } from '@Types/tournamentTypes';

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
    const count = step.excludedDirectives.length;
    const note = `${count} ${count === 1 ? 'directive was' : 'directives were'} excluded due to participants limit`;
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

export function getTallyReport({
  matchUps,
  order,
  report,
}: {
  /** in context a side carries its participant, whose name is reported */
  matchUps: { sides?: { participantId?: string; participant?: { participantName?: string } }[] }[];
  order?: (FinishingPosition & Pick<TallyResult, 'provisionalOrder'>)[];
  report?: TallyReportEntry[];
}) {
  const participants: ParticipantNames = {};

  matchUps.forEach(({ sides }) => {
    // a stored matchUp that has not been played may carry no sides
    (sides ?? []).forEach((side) => {
      if (side.participantId && side.participant) {
        participants[side.participantId] = side.participant.participantName;
      }
    });
  });

  const readable: string[] = [];

  if (Array.isArray(report)) {
    report.forEach((step, i) => {
      // a step's groups and excluded directives are declared open; the ordering writes them in these shapes
      processReportStep(step as ReportStep, i, participants, readable);
    });
  }

  readable.push('Final Order:');
  // the tally always supplies an order: its final one, or the provisional one of an incomplete group
  (order ?? []).forEach((orderEntry) => {
    const { participantId, resolved } = orderEntry;
    const pOrder = orderEntry.groupOrder || orderEntry.provisionalOrder;
    readable.push(`${pOrder}: ${participants[participantId]} => resolved: ${!!resolved}`);
  });

  return readable.join('\r\n');
}
