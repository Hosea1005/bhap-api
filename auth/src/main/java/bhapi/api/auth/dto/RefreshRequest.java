package bhapi.api.auth.dto;

/**
 * Body opsional untuk /refresh dan /logout -- cuma dipakai klien mobile yang
 * tidak punya cookie jar otomatis (simpan refreshToken manual di secure
 * storage). Klien web cukup andalkan cookie httpOnly, body ini boleh kosong.
 */
public record RefreshRequest(String refreshToken) {}
