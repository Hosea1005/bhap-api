package bhapi.api.auth.dto;

import jakarta.validation.constraints.NotNull;

/** C1: true = setuju berbagi data wondr -> BHAP, false = cabut. */
public record ConsentRequest(
    @NotNull(message = "Persetujuan wajib diisi (true/false).")
    Boolean dataConsent
) {}
