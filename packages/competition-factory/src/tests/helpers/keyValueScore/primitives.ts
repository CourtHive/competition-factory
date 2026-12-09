import { keyValueMatchUpScore, type keyValueScore } from '@Scoring/entry/keyValueScore/keyValueScore';

type KeyInput = Pick<Parameters<typeof keyValueScore>[0], 'lowSide' | 'value'>;
type KeyedMatchUp = Parameters<typeof keyValueMatchUpScore>[0]['matchUp'];

export const TIEBREAK_CLOSER = { value: 'space' };

export function scoreMatchUp(params: KeyInput & { matchUp: KeyedMatchUp }) {
  const { lowSide, value } = params;
  let { matchUp } = params;
  let info, updated;
  ({ matchUp, info, updated } = keyValueMatchUpScore({
    lowSide,
    value,
    matchUp,
  }));
  return { matchUp, info, updated };
}

export function enterValues({ values, matchUp }: { values: KeyInput[]; matchUp: KeyedMatchUp }) {
  let info;
  const messages: string[] = [];
  values.forEach((item) => {
    const { lowSide, value } = item;
    ({ matchUp, info } = scoreMatchUp({ lowSide, value, matchUp }));
    if (info) messages.push(info);
  });
  return { matchUp, messages };
}
