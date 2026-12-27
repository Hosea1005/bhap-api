package bhapi.api.auth.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

public record SetUserRoleRequest(
    @NotBlank(message = "Peran wajib diisi.")
    @Pattern(regexp = "ADMIN|STAFF|APPROVER|CREDIT_ADMIN|NASABAH", message = "Peran harus ADMIN, STAFF, APPROVER, CREDIT_ADMIN, atau NASABAH.")
    String role
) {}
