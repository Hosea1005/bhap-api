import { mapsOf } from './maps.js';
import { presentDeveloper } from './developer.js';

/**
 * Database menyimpan kunci internal penyimpanan. Yang dikirim ke klien adalah
 * path endpoint yang benar-benar bisa dibuka, relatif terhadap host API.
 */
function imagePath(baseUrl, propertiesId, imageId) {
  return `${baseUrl}/properties/${propertiesId}/images/${imageId}/file`;
}

/** Bentuk F7/F8. */
function presentImage(baseUrl, image) {
  return {
    propertyImagesId: image.propertyImagesId,
    imageUrl: imagePath(baseUrl, image.propertiesId, image.propertyImagesId),
    isPrimary: Boolean(image.isPrimary),
    displayOrder: Number(image.sortOrder ?? 0),
  };
}

/** Item F1: primaryImageId internal diganti primaryImageUrl, ditambah data peta. */
function presentListItem(baseUrl, { primaryImageId, ...property }) {
  return {
    ...property,
    maps: mapsOf(property),
    primaryImageUrl: primaryImageId
      ? imagePath(baseUrl, property.propertiesId, primaryImageId)
      : null,
  };
}

/** Detail F2/F4/F5/F6: item F1 + images[] bentuk F7. */
function presentDetail(baseUrl, detail) {
  return {
    ...presentListItem(baseUrl, detail),
    ...(detail.developer && { developer: presentDeveloper(baseUrl, detail.developer) }),
    images: (detail.images ?? []).map((image) => presentImage(baseUrl, image)),
  };
}

export { imagePath, presentImage, presentListItem, presentDetail };
