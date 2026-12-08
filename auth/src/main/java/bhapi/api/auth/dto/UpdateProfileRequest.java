package bhapi.api.auth.dto;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Size;

/**
 * Hanya name dan phone -- sama dengan updateProfile di bhap-api. Email adalah
 * kunci login dan peran adalah batas keamanan, jadi keduanya tidak bisa
 * diubah di sini. Field lain yang ikut terkirim diabaikan.
 */
public record UpdateProfileRequest(
    @Size(min = 3, max = 150, message = "Nama harus 3-150 karakter.")
    String name,

    @Size(max = 25, message = "Nomor telepon maksimal 25 karakter.")
    String phone
) {
    public UpdateProfileRequest {
        name = name == null ? null : name.trim();
        phone = phone == null ? null : phone.trim();
    }

    /** PATCH kosong hampir selalu bug di klien; membalas 200 akan menyembunyikannya. */
    @AssertTrue(message = "Tidak ada field yang diubah.")
    public boolean isAnyFieldPresent() {
        return name != null || phone != null;
    }
}
