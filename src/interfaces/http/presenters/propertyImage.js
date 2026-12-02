'use strict';

/**
 * Database menyimpan kunci internal penyimpanan. Yang dikirim ke klien adalah
 * path endpoint yang benar-benar bisa dibuka, relatif terhadap host API.
 */
function imagePath(baseUrl, propertiesId, imageId) {
  return `${baseUrl}/properties/${propertiesId}/images/${imageId}/file`;
}

function presentImage(baseUrl, image) {
  return { ...image, url: imagePath(baseUrl, image.propertiesId, image.propertyImagesId) };
}

function presentListItem(baseUrl, { primaryImageId, ...property }) {
  return {
    ...property,
    primaryImageUrl: primaryImageId
      ? imagePath(baseUrl, property.propertiesId, primaryImageId)
      : null,
  };
}

module.exports = { imagePath, presentImage, presentListItem };
