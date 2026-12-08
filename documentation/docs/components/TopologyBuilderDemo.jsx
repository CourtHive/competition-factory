import { useEffect, useRef, useState } from 'react';
import 'courthive-components/dist/courthive-components.css';

const TopologyBuilderDemo = () => {
  const containerRef = useRef(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!containerRef.current) return;
    let unmounted = false;

    import('courthive-components')
      .then(({ TopologyBuilderControl }) => {
        if (unmounted || !containerRef.current) return;
        containerRef.current.innerHTML = '';

        const controller = new TopologyBuilderControl({});
        controller.render(containerRef.current);
        setLoaded(true);
      })
      .catch((err) => {
        console.error('Failed to load courthive-components:', err);
        if (!unmounted) setError('Failed to load Topology Builder');
      });

    return () => {
      unmounted = true;
    };
  }, []);

  return (
    <div>
      {!loaded && !error && <div>Loading Topology Builder...</div>}
      {error && (
        <div className="alert alert--danger" role="alert">
          {error}
        </div>
      )}
      <style>{`.tb-layout .button.is-success { display: none; }`}</style>
      <div ref={containerRef} style={{ height: '800px' }} />
    </div>
  );
};

export default TopologyBuilderDemo;
