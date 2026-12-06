export function generateAddress(addressAttributes: {
  cities?: string[];
  states?: string[];
  postalCodes?: string[];
  nationalityCode?: string;
  participantIndex: number;
}) {
  const { cities, states, postalCodes, nationalityCode, participantIndex } = addressAttributes;
  return {
    postalCode: postalCodes?.[participantIndex],
    state: states?.[participantIndex],
    city: cities?.[participantIndex],
    countryCode: nationalityCode,
  };
}
