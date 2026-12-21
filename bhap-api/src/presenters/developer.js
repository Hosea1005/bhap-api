import { createHash } from 'node:crypto';

/**
 * Kunci logo internal diganti logoUrl. `v` berubah tiap logo diganti, supaya
 * browser dan aplikasi tidak menampilkan logo lama dari cache.
 */
function presentDeveloper(baseUrl, { logoKey, ...developer }) {
  const version = logoKey ? createHash('sha256').update(logoKey).digest('hex').slice(0, 8) : null;
  return {
    ...developer,
    logoUrl: logoKey ? `${baseUrl}/developers/${developer.developersId}/logo/file?v=${version}` : null,
  };
}

export { presentDeveloper };
