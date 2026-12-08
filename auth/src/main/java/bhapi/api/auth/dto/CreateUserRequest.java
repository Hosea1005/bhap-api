package bhapi.api.auth.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import bhapi.api.auth.model.AppUser;

/** Akun yang dibuat ADMIN (termasuk STAFF/ADMIN lain): peran diterima dari input. */
public record CreateUserRequest(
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

    @Size(max = 25, message = "Nomor telepon maksimal 25 karakter.")
    String phone,

    @NotBlank(message = "Peran wajib diisi.")
    @Pattern(regexp = "ADMIN|STAFF|NASABAH", message = "Peran harus ADMIN, STAFF, atau NASABAH.")
    String role
) {
    public CreateUserRequest {
        email = AppUser.normalizeEmail(email);
        name = name == null ? null : name.trim();
    }
}
