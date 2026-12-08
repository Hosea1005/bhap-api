package bhapi.api.auth.dto;

import jakarta.validation.constraints.NotNull;

public record SetUserStatusRequest(
    @NotNull(message = "isActive wajib diisi (true/false).")
    Boolean isActive
) {}
