import { tournamentEngine } from '../../index';

/** The direct and queued APIs accept the same structure assignments. Checked by tsc. */
export function positionAssignmentCompileChecks() {
  const params = {
    drawId: 'draw',
    structureId: 'structure',
    structurePositionAssignments: [{ structureId: 'structure', positionAssignments: [{ drawPosition: 4 }] }],
  };
  tournamentEngine.setPositionAssignments(params);
  tournamentEngine.executionQueue([{ method: 'setPositionAssignments', params }]);

  const invalid = {
    ...params,
    structurePositionAssignments: [{ structureId: 'structure', positionAssignments: [{ drawPosition: 'four' }] }],
  };
  // @ts-expect-error draw positions are numeric
  tournamentEngine.setPositionAssignments(invalid);
  // @ts-expect-error queued assignments also require numeric draw positions
  tournamentEngine.executionQueue([{ method: 'setPositionAssignments', params: invalid }]);
}
