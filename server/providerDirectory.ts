export function toPublicProvider(profile: any) {
  if (!profile || profile.verification_status !== "Verified") return null;
  return {
    id: profile.id,
    business_name: profile.business_name,
    county: profile.county,
    service_areas: Array.isArray(profile.service_areas) ? profile.service_areas : [],
    services: Array.isArray(profile.services) ? profile.services : [],
    rigs_and_equipment: profile.rigs_and_equipment || "Not specified",
    wra_licence_number: profile.wra_licence_number || null,
    nca_registration_number: profile.nca_registration_number || null,
    verification_status: profile.verification_status,
    availability_status: profile.availability_status,
    updated_at: profile.updated_at,
  };
}

export function canAcceptQuote(profile: any, providerId: unknown) {
  return Boolean(
    profile &&
      profile.id === String(providerId || "") &&
      profile.verification_status === "Verified" &&
      profile.availability_status === "Available"
  );
}
