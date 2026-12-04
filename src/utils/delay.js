/**
 * Jeda buatan, dipakai adapter mock (lihat identity/MockIdentityVerificationService.js
 * dan creditbureau/MockCreditBureauService.js) supaya responsnya terasa
 * seperti benar-benar memanggil layanan pihak ketiga, bukan langsung
 * mengembalikan data statis dalam hitungan milidetik.
 */
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export { delay };
