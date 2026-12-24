/** How many winners feed each next match by position. Other round sizes await a separate placement. */
export function winnerFeedWidth(current: number, next: number) {
  if (!next) return 0;
  if (current === next) return 1;
  return current === 2 * next ? 2 : 0;
}
