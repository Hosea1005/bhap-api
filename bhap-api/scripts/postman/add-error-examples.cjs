// Menambah contoh respons error (kode baru dari permintaan FE) ke collection.
// Kuota unit dicek saat pemutus menyetujui (L3), bukan saat analis merekomendasikan (L1).
// Bentuk body sama persis dengan presenters/response.js fail(); traceId diganti placeholder.
// Pemakaian: node add-error-examples.cjs <collection.json>
const fs = require('fs');
const file = process.argv[2];
const c = JSON.parse(fs.readFileSync(file, 'utf8'));
const all = [];
(function walk(items) { for (const i of items) (i.item ? walk(i.item) : all.push(i)); })(c.item);
const find = (prefix) => {
  const it = all.find((i) => i.name.startsWith(prefix));
  if (!it) throw new Error('request tidak ada: ' + prefix);
  return it;
};

function example(item, name, error, bodyPatch) {
  const originalRequest = JSON.parse(JSON.stringify(item.response[0].originalRequest));
  if (bodyPatch && originalRequest.body?.mode === 'raw') {
    const raw = originalRequest.body.raw;
    originalRequest.body.raw = bodyPatch(raw);
  }
  return {
    name,
    originalRequest,
    status: 'Unprocessable Entity',
    code: 422,
    _postman_previewlanguage: 'json',
    header: [{ key: 'Content-Type', value: 'application/json; charset=utf-8' }],
    cookie: [],
    body: JSON.stringify({ error: { ...error, traceId: '<traceId>' } }, null, 2),
  };
}

const withoutConfirmation = (raw) => raw.replace(/,\s*"confirmationId":\s*"[^"]*"/, '');
const withConfirmation = (id) => (raw) => raw.replace(/"confirmationId":\s*"[^"]*"/, `"confirmationId": "${id}"`);

const I1 = find('I1 ');
const L3 = find('L3 · Pemutus: setujui');
const keep = (item) => { item.response = item.response.filter((r) => r.code < 400); };
keep(I1);
keep(L3);

I1.response.push(
  example(I1, '422 CONFIRMATION_REQUIRED (confirmationId wajib)', {
    code: 'CONFIRMATION_REQUIRED',
    message: 'Konfirmasi pengajuan di wondr dulu sebelum mengirim pengajuan.',
  }, withoutConfirmation),
  example(I1, '422 CONFIRMATION_NOT_APPROVED (sudah dipakai)', {
    code: 'CONFIRMATION_NOT_APPROVED',
    message: 'Konfirmasi wondr ini sudah dipakai untuk pengajuan lain. Minta konfirmasi baru.',
    details: { field: 'confirmationId', status: 'USED' },
  }),
  example(I1, '422 CONFIRMATION_NOT_APPROVED (kedaluwarsa)', {
    code: 'CONFIRMATION_NOT_APPROVED',
    message: 'Konfirmasi wondr sudah kedaluwarsa. Minta konfirmasi baru.',
    details: { field: 'confirmationId', status: 'EXPIRED' },
  }),
  example(I1, '422 CONFIRMATION_NOT_APPROVED (belum disetujui)', {
    code: 'CONFIRMATION_NOT_APPROVED',
    message: 'Konfirmasi wondr belum disetujui.',
    details: { field: 'confirmationId', status: 'PENDING' },
  }),
  example(I1, '422 CONFIRMATION_NOT_APPROVED (tidak ditemukan)', {
    code: 'CONFIRMATION_NOT_APPROVED',
    message: 'Konfirmasi wondr tidak ditemukan. Minta konfirmasi baru.',
    details: { field: 'confirmationId', status: 'NOT_FOUND' },
  }, withConfirmation('cf-tidak-ada')),
  example(I1, '422 UNIT_QUOTA_EXHAUSTED (unit habis)', {
    code: 'UNIT_QUOTA_EXHAUSTED',
    message: 'Unit properti ini sudah habis terjual.',
    details: { field: 'propertiesId', unitQuota: 10, unitsRemaining: 0 },
  }),
);

const propertyId = (() => {
  try { return JSON.parse(find('I3 ').response[0].body).data.property.propertiesId; } catch { return 247; }
})();
L3.response.push(
  example(L3, '422 UNIT_QUOTA_EXHAUSTED (unit habis saat disetujui)', {
    code: 'UNIT_QUOTA_EXHAUSTED',
    message: 'Unit properti ini sudah habis terjual.',
    details: { propertiesId: propertyId, unitQuota: 10, unitsRemaining: 0 },
  }),
);

fs.writeFileSync(file, JSON.stringify(c, null, 2) + '\n');
console.log('I1 examples', I1.response.length, 'L3 examples', L3.response.length);
