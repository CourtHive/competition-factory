import { Participant } from '@Types/tournamentTypes';

// a grouping's online resources (a team's logo, say) ride on each membership, so a side showing an individual can
// show the team they play for; each membership gets its own copies, as no two hydrated participants share an object
export function membershipResources(grouping: Participant): Pick<Participant, 'onlineResources'> {
  const { onlineResources } = grouping;
  return onlineResources?.length ? { onlineResources: onlineResources.map((resource) => ({ ...resource })) } : {};
}
