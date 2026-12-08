import { tournamentEngine, mocksEngine } from 'competition-factory';
import { useEffect, useState, useRef } from 'react';

const BurstChart = ({ drawSize = 32, seedsCount = 8 }) => {
  const [courthiveComponents, setCourthiveComponents] = useState(null);
  const [error, setError] = useState(null);
  const containerRef = useRef(null);

  useEffect(() => {
    let unmounted = false;
    import('courthive-components')
      .then((module) => {
        if (!unmounted) setCourthiveComponents(module);
      })
      .catch((err) => {
        console.error('Failed to load courthive-components:', err);
        if (!unmounted) setError('Failed to load burst chart');
      });
    return () => {
      unmounted = true;
    };
  }, []);

  useEffect(() => {
    if (!courthiveComponents || !containerRef.current) return;

    const { burstChart, fromFactoryDrawData } = courthiveComponents;

    const drawProfile = { seedsCount, drawSize, drawType: 'SINGLE_ELIMINATION' };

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

    const structure = eventData?.drawsData?.[0]?.structures?.[0];
    if (!structure) return;

    const sunburstData = fromFactoryDrawData(structure);
    const title = tournamentRecord?.tournamentName || 'Tournament Draw';

    const chart = burstChart({ colorBySeeds: true });

    while (containerRef.current.firstChild) {
      containerRef.current.removeChild(containerRef.current.firstChild);
    }

    chart.render(containerRef.current, sunburstData, title);
  }, [courthiveComponents, drawSize, seedsCount]);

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

  return <div ref={containerRef} />;
};

export default BurstChart;
