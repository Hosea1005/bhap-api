package bhapi.api.auth.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import bhapi.api.auth.model.AppUser;

/**
 * B6: undang akun STAFF/ADMIN. Akun nasabah tidak dibuat di sini (A1).
 *
 * password opsional: tanpa password akun berstatus undangan PENDING dan belum
 * bisa login sampai kata sandinya ditetapkan (mekanisme undangan = TERBUKA).
 * Dengan password, akun langsung aktif (kompatibel dengan klien lama).
 */
public record CreateUserRequest(
    @NotBlank(message = "Nama wajib diisi.")
    @Size(min = 3, max = 150, message = "Nama harus 3-150 karakter.")
    String name,

    @NotBlank(message = "Email wajib diisi.")
    @Email(message = "Format email belum sesuai.")
    @Size(max = 150, message = "Email maksimal 150 karakter.")
    String email,

    @Size(min = 8, max = 100, message = "Kata sandi harus 8-100 karakter.")
    String password,

    @Pattern(regexp = "\\d{8,15}", message = "Nomor HP harus 8-15 digit.")
    String phone,

    @NotBlank(message = "Peran wajib diisi.")
    @Pattern(regexp = "STAFF|APPROVER|CREDIT_ADMIN|ADMIN", message = "Peran harus STAFF, APPROVER, CREDIT_ADMIN, atau ADMIN.")
    String role,

    @Positive(message = "Cabang tidak valid.")
    Long branchesId
) {
    public CreateUserRequest {
        email = AppUser.normalizeEmail(email);
        name = name == null ? null : name.trim();
        phone = PhoneNumbers.normalize(phone);
    }
}
