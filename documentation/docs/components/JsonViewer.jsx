import { useEffect, useRef } from 'react';
import { createJsonViewer } from '../helpers/jsonViewer';

/**
 * React wrapper for JsonViewer - Modern replacement for RenderJSON
 *
 * @param {Object} props
 * @param {any} props.data - The data to display
 * @param {number} props.expandToLevel - Number of levels to expand (default: 1)
 * @param {boolean} props.expandRoot - Whether to expand root (default: true)
 * @param {boolean} props.hideRoot - Whether to hide root node (default: false)
 *
 * The older RenderJSON props `root`, `sortObjectKeys`, `colorScheme` and `invertTheme` are still accepted from
 * existing pages and ignored: keys are always sorted and the default theme is always used.
 */
export const JsonViewer = ({ data, expandToLevel = 1, expandRoot = true, hideRoot = false }) => {
  const containerRef = useRef(null);
  const viewerRef = useRef(null);

  useEffect(() => {
    if (containerRef.current && data) {
      // Clear previous content
      containerRef.current.innerHTML = '';

      // Calculate effective expand level
      const expanded = expandRoot ? expandToLevel : 0;

      // Create the viewer
      viewerRef.current = createJsonViewer(containerRef.current, data, {
        expanded,
      });

      // Apply hideRoot styling if needed
      if (hideRoot) {
        // Find and hide the first level of the tree
        const firstLine = containerRef.current.querySelector('.json-viewer-line');
        if (firstLine) {
          firstLine.style.display = 'none';
        }
        // Adjust children container to remove indentation
        const firstChildren = containerRef.current.querySelector('.json-viewer-children');
        if (firstChildren) {
          firstChildren.style.marginLeft = '0';
          firstChildren.style.borderLeft = 'none';
          firstChildren.style.paddingLeft = '0';
        }
      }
    }
  }, [data, expandToLevel, expandRoot, hideRoot]);

  return <div ref={containerRef} className="json-viewer-container" style={{ marginBottom: '1em' }} />;
};

export default JsonViewer;
