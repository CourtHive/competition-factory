import { tournamentEngine, mocksEngine, tools, factoryConstants } from 'competition-factory';
import { useEffect, useState } from 'react';

const { AD_HOC } = factoryConstants.drawDefinitionConstants;

const DrawType = ({ drawType, drawSize = 8 }) => {
  const [courthiveComponents, setCourthiveComponents] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    // Dynamically import courthive-components only on client-side
    let unmounted = false;
    import('courthive-components')
      .then((module) => {
        if (!unmounted) setCourthiveComponents(module);
      })
      .catch((err) => {
        console.error('Failed to load courthive-components:', err);
        if (!unmounted) setError('Failed to load draw');
      });
    return () => {
      unmounted = true;
    };
  }, []);

  if (error) {
    return (
      <div className="alert alert--danger" role="alert">
        {error}
      </div>
    );
  }

  if (!courthiveComponents) {
    return <div>Loading...</div>;
  }

  const { compositions, renderStructure } = courthiveComponents;
  const drawProfile = {
    seedsCount: 4,
    drawType,
    drawSize,
  };
  if (drawType === AD_HOC) Object.assign(drawProfile, { automated: true, roundsCount: 3 });

  const result = mocksEngine.generateTournamentRecord({
    drawProfiles: [drawProfile],
    completeAllMatchUps: true,
    randomWinningSide: true,
  });

  const { tournamentRecord, eventIds } = result || {};
  const eventId = eventIds?.[0];

  const { eventData } =
    tournamentEngine.setState(tournamentRecord).getEventData({
      participantsProfile: { withIOC: true, withISO2: true },
      eventId,
    }) || {};

  const structures = eventData?.drawsData?.[0]?.structures || [];
  const initialStructureId = structures[0]?.structureId;
  const structure = structures?.find((structure) => structure.structureId === initialStructureId);
  const roundMatchUps = structure?.roundMatchUps;
  const matchUps = roundMatchUps ? Object.values(roundMatchUps)?.flat() : [];

  const isDark = document.documentElement.dataset.theme === 'dark';
  const compositionName = isDark
    ? 'French'
    : tools.randomMember(['Australian', 'Wimbledon', 'National', 'US Open', 'French', 'ITF']);

  const newNode = renderStructure({
    composition: compositions[compositionName],
    matchUps,
  });

  return (
    <div style={{ zoom: 0.9 }}>
      <div
        ref={(nodeElement) => {
          while (nodeElement?.firstChild) {
            nodeElement.removeChild(nodeElement.firstChild);
          }
          nodeElement?.appendChild(newNode);
        }}
      />
    </div>
  );
};

export default DrawType;
