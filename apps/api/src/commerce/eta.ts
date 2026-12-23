import type { EtaBreakdown } from "@twiggy/shared";

/**
 * Documented deterministic city-center coordinates used when a user has no saved lat/lng.
 */
export const CITY_CENTROIDS: Readonly<Record<string, { lat: number; lng: number }>> = {
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  delhi: { lat: 28.6139, lng: 77.209 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  pune: { lat: 18.5204, lng: 73.8567 },
  chennai: { lat: 13.0827, lng: 80.2707 },
};

export const ETA_CONSTANTS = {
  EARTH_RADIUS_KM: 6371,
  ROAD_DISTANCE_FACTOR: 1.25,
  COURIER_SPEED_KMH: 20,
  HANDOFF_BUFFER_MINUTES: 2,
  MIN_TRAVEL_MINUTES: 5,
  DEFAULT_FALLBACK_DISTANCE_KM: 3.0,
} as const;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Haversine great-circle distance in kilometers, rounded to 2 decimals.
 */
export function haversineDistanceKm(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
): number {
  const dLat = toRadians(toLat - fromLat);
  const dLng = toRadians(toLng - fromLng);
  const lat1 = toRadians(fromLat);
  const lat2 = toRadians(toLat);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((ETA_CONSTANTS.EARTH_RADIUS_KM * c).toFixed(2));
}

export interface EtaInput {
  restaurantLat: number;
  restaurantLng: number;
  restaurantCity: string;
  prepMinutes: number;
  userLat?: number | null;
  userLng?: number | null;
  coordinateSource?: EtaBreakdown["coordinateSource"];
}

/**
 * Deterministic delivery ETA calculation (zero randomness):
 *   roadDistanceKm = round2(haversineKm * 1.25)
 *   travelMinutes  = max(5, ceil((roadDistanceKm / 20) * 60) + 2)
 *   etaMinutes     = prepMinutes + travelMinutes
 */
export function calculateEta(input: EtaInput): EtaBreakdown {
  const prepMinutes = Math.max(1, Math.round(input.prepMinutes));

  let haversineKm: number;
  let coordinateSource: EtaBreakdown["coordinateSource"];

  if (
    typeof input.userLat === "number" &&
    typeof input.userLng === "number" &&
    Number.isFinite(input.userLat) &&
    Number.isFinite(input.userLng)
  ) {
    haversineKm = haversineDistanceKm(
      input.restaurantLat,
      input.restaurantLng,
      input.userLat,
      input.userLng,
    );
    coordinateSource = input.coordinateSource ?? "request";
  } else {
    const centroid = CITY_CENTROIDS[input.restaurantCity.trim().toLowerCase()];
    if (centroid) {
      haversineKm = haversineDistanceKm(
        input.restaurantLat,
        input.restaurantLng,
        centroid.lat,
        centroid.lng,
      );
      coordinateSource = "city_centroid";
    } else {
      haversineKm = ETA_CONSTANTS.DEFAULT_FALLBACK_DISTANCE_KM;
      coordinateSource = "default_fallback";
    }
  }

  const distanceKm = Number((haversineKm * ETA_CONSTANTS.ROAD_DISTANCE_FACTOR).toFixed(2));
  const rawTravelMinutes =
    Math.ceil((distanceKm / ETA_CONSTANTS.COURIER_SPEED_KMH) * 60) +
    ETA_CONSTANTS.HANDOFF_BUFFER_MINUTES;
  const travelMinutes = Math.max(ETA_CONSTANTS.MIN_TRAVEL_MINUTES, rawTravelMinutes);

  return {
    distanceKm,
    haversineKm,
    prepMinutes,
    travelMinutes,
    etaMinutes: prepMinutes + travelMinutes,
    coordinateSource,
  };
}
