import { keyValueMatchUpScore, type keyValueScore } from '@Scoring/entry/keyValueScore/keyValueScore';

type KeyInput = Pick<Parameters<typeof keyValueScore>[0], 'lowSide' | 'value'>;

export const TIEBREAK_CLOSER = { value: 'space' };

export function scoreMatchUp(params) {
  const { lowSide, value }: KeyInput = params;
  let { matchUp } = params;
  let info, updated;
  ({ matchUp, info, updated } = keyValueMatchUpScore({
    lowSide,
    value,
    matchUp,
  }));
  return { matchUp, info, updated };
}

export function enterValues({ values, matchUp }) {
  let info;
  const messages: string[] = [];
  values.forEach((item: KeyInput) => {
    const { lowSide, value } = item;
    ({ matchUp, info } = scoreMatchUp({ lowSide, value, matchUp }));
    if (info) messages.push(info);
  });
  return { matchUp, messages };
}
