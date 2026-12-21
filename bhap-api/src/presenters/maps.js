/**
 * Data peta siap pakai untuk klien: titik marker dan tautan Google Maps
 * (format resmi Maps URLs, tanpa API key). null bila koordinat belum diisi.
 */
function mapsOf({ latitude, longitude }) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  const coordinates = encodeURIComponent(`${latitude},${longitude}`);
  return {
    latitude,
    longitude,
    googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${coordinates}`,
    directionsUrl: `https://www.google.com/maps/dir/?api=1&destination=${coordinates}`,
  };
}

export { mapsOf };
