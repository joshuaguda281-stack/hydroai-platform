import { createQuoteRequestInFirestore, fetchUserQuotesFromFirestore, updateQuoteStatusInFirestore } from "./platformData.js";

function normalizeQuoteRecord(item) {
  return {
    id: item.id,
    area: item.area_label || item.area || "Selected site",
    status: item.status || "New",
    createdAt: item.created_at || null,
    fieldLogs: Array.isArray(item.field_logs) ? item.field_logs : [],
    provider: {
      id: item.provider_id,
      name: item.provider_name,
      price: item.rate_per_m_kes,
      requestDetails: {
        targetDepthM: item.target_depth_m,
        waterUse: item.water_use,
        includePermits: item.include_permits,
        estimatedDrillingKes: item.estimated_drilling_kes,
        quotedTotalKes: item.quoted_total_kes,
        notes: item.site_notes || "",
        drillerNotes: item.driller_notes || "",
        latitude: item.latitude,
        longitude: item.longitude,
        parcelId: item.parcel_id || null,
      },
    },
  };
}

export async function fetchQuoteRequests(user) {
  if (!user?.uid) return [];
  const data = await fetchUserQuotesFromFirestore(user);
  return Array.isArray(data) ? data.map(normalizeQuoteRecord) : [];
}

export async function submitQuoteRequestToApi(payload, user) {
  const created = await createQuoteRequestInFirestore(user, payload);
  return normalizeQuoteRecord(created);
}

export async function updateQuoteStatusOnApi(quoteId, statusValue, extra = {}) {
  const updated = await updateQuoteStatusInFirestore(quoteId, statusValue, extra);
  return normalizeQuoteRecord(updated);
}

