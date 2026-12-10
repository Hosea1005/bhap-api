package bhapi.api.auth.dto;

import java.time.Instant;
import java.util.Map;
import java.util.function.Function;

import bhapi.api.auth.model.AppUser;

/**
 * Bentuk user di response (B1/B2/B4-B7). Satu bentuk untuk semua endpoint;
 * field yang tidak relevan untuk peran tertentu bernilai null.
 *
 * dataConsentAt sengaja selalu dikirim, termasuk null: handoff membedakan
 * "null = belum/dicabut" dari "field tidak ada = backend lama".
 * password_hash tidak pernah ikut.
 */
public record UserResponse(
    Long appUsersId,
    String name,
    String nickname,
    String email,
    String role,
    String phone,
    boolean isActive,
    Instant createdAt,
    Instant updatedAt,
    Instant dataConsentAt,
    Map<String, Object> preferredBranch,
    Instant lastLoginAt,
    Map<String, Object> branch,
    String invitationStatus
) {
    /** branchSummary: branchesId -> {branchesId, name} atau null (BranchDirectory::summary). */
    public static UserResponse from(AppUser user, Function<Long, Map<String, Object>> branchSummary) {
        return new UserResponse(
            user.getId(),
            user.getName(),
            nickname(user.getName()),
            user.getEmail(),
            user.getRole(),
            user.getPhone(),
            user.isActiveUser(),
            user.getCreatedAt(),
            user.getUpdatedAt(),
            user.getDataConsentAt(),
            branchSummary.apply(user.getPreferredBranchesId()),
            user.getLastLoginAt(),
            branchSummary.apply(user.getBranchesId()),
            user.getInvitationStatus()
        );
    }

    /** Untuk konteks tanpa akses cabang (mis. test). */
    public static UserResponse from(AppUser user) {
        return from(user, id -> id == null ? null : Map.of("branchesId", id));
    }

    /** Nama panggilan = kata pertama nama, tanpa awalan data contoh "SIM". */
    static String nickname(String name) {
        if (name == null || name.isBlank()) return null;
        String[] words = name.trim().split("\\s+");
        if (words.length > 1 && "SIM".equals(words[0])) return words[1];
        return words[0];
    }
}
