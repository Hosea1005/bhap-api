/**
 * Jarak garis lurus (great-circle, rumus haversine) antara dua titik WGS84.
 * Bukan jarak tempuh jalan: cukup untuk mengurutkan cabang terdekat.
 */

const EARTH_RADIUS_KM = 6371.0088;

const toRadians = (degrees) => (degrees * Math.PI) / 180;

/** Titik sah = lintang dan bujur sama-sama angka. */
function hasCoordinates(point) {
  return Number.isFinite(point?.latitude) && Number.isFinite(point?.longitude);
}

/**
 * @param {{latitude: number, longitude: number}} from
 * @param {{latitude: number, longitude: number}} to
 * @returns {number|null} km, dibulatkan 1 desimal; null bila salah satu tanpa koordinat
 */
function distanceKm(from, to) {
  if (!hasCoordinates(from) || !hasCoordinates(to)) return null;
  const dLat = toRadians(to.latitude - from.latitude);
  const dLng = toRadians(to.longitude - from.longitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(from.latitude)) * Math.cos(toRadians(to.latitude)) * Math.sin(dLng / 2) ** 2;
  const km = 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
  return Math.round(km * 10) / 10;
}

export { distanceKm, hasCoordinates };
