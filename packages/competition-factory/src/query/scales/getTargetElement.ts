export function getTargetElement(target, element) {
  // TODO(B10): A zero in the level array falls through to the next index and can return that level's points.
  return (
    (target && element && Array.isArray(element) && element[target - 1]) ||
    (typeof element === 'object' && element[target])
  );
}
