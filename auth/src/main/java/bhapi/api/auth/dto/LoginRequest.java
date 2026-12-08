package bhapi.api.auth.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import bhapi.api.auth.model.AppUser;

public record LoginRequest(
    @NotBlank(message = "Email wajib diisi.")
    @Size(max = 150, message = "Email maksimal 150 karakter.")
    String email,

    // Batas atas mencegah bcrypt dipakai membakar CPU dengan password raksasa.
    @NotBlank(message = "Password wajib diisi.")
    @Size(max = 100, message = "Password maksimal 100 karakter.")
    String password
) {
    /** Dinormalkan sebelum divalidasi, sama seperti RegisterRequest. */
    public LoginRequest {
        email = AppUser.normalizeEmail(email);
    }
}
