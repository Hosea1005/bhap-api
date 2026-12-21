import test from 'node:test';
import assert from 'node:assert/strict';

import { presentDetail, presentListItem } from '../../src/presenters/propertyImage.js';

test('maps: tautan Google Maps dari koordinat, null bila belum diisi', () => {
  const item = presentListItem('/api/v1', { propertiesId: 1, latitude: -6.39, longitude: 106.82 });
  assert.deepEqual(item.maps, {
    latitude: -6.39,
    longitude: 106.82,
    googleMapsUrl: 'https://www.google.com/maps/search/?api=1&query=-6.39%2C106.82',
    directionsUrl: 'https://www.google.com/maps/dir/?api=1&destination=-6.39%2C106.82',
  });
  assert.equal(presentListItem('/api/v1', { propertiesId: 1, latitude: null, longitude: null }).maps, null);
  assert.deepEqual(presentListItem('', { latitude: 0, longitude: 0 }).maps.latitude, 0);
});

test('detail properti: developer memakai logoUrl, kunci internal tidak bocor', () => {
  const { developer } = presentDetail('/api/v1', { propertiesId: 1, developer: { developersId: 3, logoKey: 'rahasia.png' } });
  assert.match(developer.logoUrl, /^\/api\/v1\/developers\/3\/logo\/file\?v=/);
  assert.equal(JSON.stringify(developer).includes('rahasia'), false);
});
