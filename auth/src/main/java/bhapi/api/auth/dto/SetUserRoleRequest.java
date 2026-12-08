package bhapi.api.auth.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

public record SetUserRoleRequest(
    @NotBlank(message = "Peran wajib diisi.")
    @Pattern(regexp = "ADMIN|STAFF|NASABAH", message = "Peran harus ADMIN, STAFF, atau NASABAH.")
    String role
) {}
