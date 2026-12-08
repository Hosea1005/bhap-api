package bhapi.api.auth.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record ChangePasswordRequest(
    @NotBlank(message = "Password lama wajib diisi.")
    @Size(max = 100, message = "Password maksimal 100 karakter.")
    String currentPassword,

    @NotBlank(message = "Password baru wajib diisi.")
    @Size(min = 8, max = 100, message = "Password baru harus 8-100 karakter.")
    String newPassword
) {}
