/** a drawPosition an assignment can be written for: a positive integer, never null or undefined */
export function isDrawPosition(drawPosition: unknown): drawPosition is number {
  return Number.isInteger(drawPosition) && (drawPosition as number) > 0;
}
