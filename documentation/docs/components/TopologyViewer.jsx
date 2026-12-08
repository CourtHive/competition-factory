import { useEffect, useRef, useState } from 'react';
import 'courthive-components/dist/courthive-components.css';

/**
 * Read-only topology viewer for draw type documentation pages.
 * Renders a pre-loaded topology with draggable nodes but no editing controls.
 *
 * Props:
 *   initialState - TopologyState with nodes, edges, drawName
 *   height       - Container height in px (default 400)
 */
const TopologyViewer = ({ initialState, height = 400 }) => {
  const containerRef = useRef(null);
  // The control is built once, from the state it was first given; later prop changes must not rebuild
  // it (that would discard nodes the reader has dragged). The ref makes that "initial only" explicit.
  const initialStateRef = useRef(initialState);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!containerRef.current) return;
    let unmounted = false;

    import('courthive-components')
      .then(({ TopologyBuilderControl }) => {
        if (unmounted || !containerRef.current) return;
        containerRef.current.innerHTML = '';

        const state = initialStateRef.current;
        const controller = new TopologyBuilderControl({
          initialState: {
            ...state,
            templateName: state.templateName ?? state.drawName,
          },
          readOnly: true,
          hideDelete: true,
          hideGenerate: true,
          hideTemplates: true,
        });
        controller.render(containerRef.current);
        setLoaded(true);
      })
      .catch((err) => {
        console.error('Failed to load courthive-components:', err);
        if (!unmounted) setError('Failed to load topology viewer');
      });

    return () => {
      unmounted = true;
    };
  }, []);

  return (
    <div>
      {!loaded && !error && <div>Loading topology...</div>}
      {error && (
        <div className="alert alert--danger" role="alert">
          {error}
        </div>
      )}
      <div ref={containerRef} style={{ height: `${height}px` }} />
    </div>
  );
};

export default TopologyViewer;
