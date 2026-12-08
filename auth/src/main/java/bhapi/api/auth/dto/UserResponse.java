package bhapi.api.auth.dto;

import java.time.Instant;

import bhapi.api.auth.model.AppUser;

/**
 * Bentuk user di response -- sama persis dengan User.toJSON() di bhap-api
 * (models/User.js), supaya klien tidak perlu membedakan user dari login
 * (service auth) dan dari GET /users/me (bhap-api). password_hash tidak
 * pernah ikut.
 */
public record UserResponse(
    Long appUsersId,
    String name,
    String email,
    String role,
    String phone,
    boolean isActive,
    Instant createdAt,
    Instant updatedAt
) {
    public static UserResponse from(AppUser user) {
        return new UserResponse(
            user.getId(),
            user.getName(),
            user.getEmail(),
            user.getRole(),
            user.getPhone(),
            user.isActiveUser(),
            user.getCreatedAt(),
            user.getUpdatedAt()
        );
    }
}
