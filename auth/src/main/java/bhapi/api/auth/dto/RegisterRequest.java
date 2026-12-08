package bhapi.api.auth.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import bhapi.api.auth.model.AppUser;

/**
 * Batas disamakan dengan validators/common.schemas.js di bhap-api dan CHECK /
 * panjang kolom di sql/01-ddl.sql, supaya input kepanjangan ditolak 400 dengan
 * pesan yang jelas -- bukan lolos lalu jatuh jadi 500 karena ORA-12899.
 */
public record RegisterRequest(
    @NotBlank(message = "Nama wajib diisi.")
    @Size(min = 3, max = 150, message = "Nama harus 3-150 karakter.")
    String name,

    @NotBlank(message = "Email wajib diisi.")
    @Email(message = "Format email tidak valid.")
    @Size(max = 150, message = "Email maksimal 150 karakter.")
    String email,

    @NotBlank(message = "Password wajib diisi.")
    @Size(min = 8, max = 100, message = "Password harus 8-100 karakter.")
    String password,

    /** Opsional, sama seperti register lama di bhap-api. */
    @Size(max = 25, message = "Nomor telepon maksimal 25 karakter.")
    String phone
) {
    /**
     * Dinormalkan SEBELUM divalidasi (sama seperti zod .trim().toLowerCase()
     * di bhap-api), supaya " Andi@Mail.com " diterima sebagai andi@mail.com,
     * bukan ditolak "Format email tidak valid.".
     */
    public RegisterRequest {
        email = AppUser.normalizeEmail(email);
        name = name == null ? null : name.trim();
    }
}
