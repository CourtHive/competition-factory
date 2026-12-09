/**
 * Default ladder policy — the shape a club ladder takes when nobody has said otherwise.
 *
 * `SWAP` over `INSERTION` and a range of 3 are the most common club settings, not a factory opinion:
 * they are chosen to be unsurprising, and every one of them is expected to be overridden.
 *
 * `ordering: RANK` is the traditional ladder and the only one the movement machinery serves. Under
 * `RATING` the standing is derived from the rating scale and what moves is the rating — see
 * `getLadderOrdering` and `getLadderStanding`.
 *
 * `dynamicRating: true` makes Dynamic the default rating mode: on a `RATING` ladder a validated
 * result updates `<ratingType>.DYNAMIC`, seeded from the published rating. A policy that sets
 * `dynamicRating: false` runs External — results never touch ratings.
 */
import { EITHER, RANK, SWAP } from '@Constants/ladderConstants';
import { POLICY_TYPE_LADDER } from '@Constants/policyConstants';
import type { LadderPolicy } from '@Types/ladderTypes';

export const POLICY_LADDER_DEFAULT = {
  [POLICY_TYPE_LADDER]: {
    policyName: 'Default Ladder',
    policyVersion: '1.0',

    ordering: RANK,
    movement: SWAP,
    dynamicRating: true,
    challengeRange: 3,

    resultValidation: EITHER,

    acceptanceDays: 5,
    playByDays: 14,
    declineForfeitsPosition: false,
  } satisfies LadderPolicy,
};

export default POLICY_LADDER_DEFAULT;
