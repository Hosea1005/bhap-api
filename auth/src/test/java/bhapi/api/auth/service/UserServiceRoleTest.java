package bhapi.api.auth.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.Optional;

import org.junit.jupiter.api.Test;

import bhapi.api.auth.dto.UpdateUserRequest;
import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.model.AppUserRepository;
import bhapi.api.auth.security.Roles;

/** Role baru (APPROVER, CREDIT_ADMIN) dan aturan cabang petugas (dokumen 35 §13 no. 2). Tanpa Spring. */
class UserServiceRoleTest {

    private final AppUserRepository users = mock(AppUserRepository.class);

    /** Cabang 1 aktif, cabang 9 nonaktif, lainnya tidak ada. */
    private final BranchDirectory branches = new BranchDirectory(null) {
        @Override
        public Optional<Branch> find(Long branchesId) {
            if (branchesId == null) return Optional.empty();
            if (branchesId == 1L) return Optional.of(new Branch(1L, "KC Bekasi", true));
            if (branchesId == 9L) return Optional.of(new Branch(9L, "KC Tutup", false));
            return Optional.empty();
        }
    };

    private final UserAuditLog audit = new UserAuditLog(null) {
        @Override
        public void record(long userId, String field, Object oldValue, Object newValue, Long changedBy) {
            // tidak dicatat di tes
        }
    };

    private final UserService service = new UserService(users, null, null, null, branches, audit);

    private static AppUser user(long id, String role, Long branchesId) {
        AppUser user = new AppUser();
        user.setId(id);
        user.setRole(role);
        user.setBranchesId(branchesId);
        return user;
    }

    private final AppUser admin = user(1L, Roles.ADMIN, null);

    private void given(AppUser target) {
        when(users.findById(target.getId())).thenReturn(Optional.of(target));
    }

    private static UpdateUserRequest update(String role, boolean sendBranch, Long branchesId) {
        UpdateUserRequest request = new UpdateUserRequest();
        request.setRole(role);
        if (sendBranch) request.setBranchesId(branchesId);
        return request;
    }

    private static void assertBranchRequired(Runnable call) {
        ApiException error = assertThrows(ApiException.class, call::run);
        assertEquals("VALIDATION_FAILED", error.getCode());
        assertEquals("branchesId", error.getField());
    }

    @Test
    void newRolesAreKnown() {
        assertTrue(Roles.ALL.contains(Roles.APPROVER));
        assertTrue(Roles.ALL.contains(Roles.CREDIT_ADMIN));
        assertTrue(Roles.isBranchOfficer(Roles.STAFF));
        assertTrue(Roles.isBranchOfficer(Roles.APPROVER));
        assertTrue(Roles.isBranchOfficer(Roles.CREDIT_ADMIN));
        assertEquals(false, Roles.isBranchOfficer(Roles.ADMIN));
        assertEquals(false, Roles.isBranchOfficer(Roles.NASABAH));
    }

    @Test
    void changeRoleToOfficerWithoutBranchIsRejected() {
        AppUser target = user(5L, Roles.ADMIN, null);
        given(target);
        for (String role : new String[] { Roles.STAFF, Roles.APPROVER, Roles.CREDIT_ADMIN }) {
            assertBranchRequired(() -> service.changeUserRole(admin, 5L, role));
        }
        assertEquals(Roles.ADMIN, target.getRole());
    }

    @Test
    void changeRoleBetweenOfficersKeepsBranch() {
        AppUser target = user(5L, Roles.STAFF, 1L);
        given(target);
        service.changeUserRole(admin, 5L, Roles.APPROVER);
        assertEquals(Roles.APPROVER, target.getRole());
        assertEquals(1L, target.getBranchesId());
    }

    @Test
    void changeRoleToAdminNeedsNoBranch() {
        AppUser target = user(5L, Roles.CREDIT_ADMIN, null);
        given(target);
        service.changeUserRole(admin, 5L, Roles.ADMIN);
        assertEquals(Roles.ADMIN, target.getRole());
    }

    @Test
    void updateRoleAndBranchTogetherIsAccepted() {
        AppUser target = user(5L, Roles.ADMIN, null);
        given(target);
        service.updateUser(admin, 5L, update(Roles.CREDIT_ADMIN, true, 1L));
        assertEquals(Roles.CREDIT_ADMIN, target.getRole());
        assertEquals(1L, target.getBranchesId());
    }

    @Test
    void updateRoleToOfficerWithoutBranchIsRejected() {
        AppUser target = user(5L, Roles.ADMIN, null);
        given(target);
        assertBranchRequired(() -> service.updateUser(admin, 5L, update(Roles.APPROVER, false, null)));
        assertBranchRequired(() -> service.updateUser(admin, 5L, update(Roles.APPROVER, true, null)));
        assertEquals(Roles.ADMIN, target.getRole());
    }

    @Test
    void removingBranchFromOfficerIsRejected() {
        AppUser target = user(5L, Roles.APPROVER, 1L);
        given(target);
        assertBranchRequired(() -> service.updateUser(admin, 5L, update(null, true, null)));
        assertEquals(1L, target.getBranchesId());
    }

    @Test
    void inactiveBranchIsRejected() {
        AppUser target = user(5L, Roles.STAFF, 1L);
        given(target);
        ApiException error = assertThrows(ApiException.class,
            () -> service.updateUser(admin, 5L, update(Roles.APPROVER, true, 9L)));
        assertEquals("branchesId", error.getField());
        assertEquals(Roles.STAFF, target.getRole());
    }

    @Test
    void ownRoleCannotBeChanged() {
        given(admin);
        ApiException error = assertThrows(ApiException.class,
            () -> service.updateUser(admin, 1L, update(Roles.STAFF, true, 1L)));
        assertEquals("BUSINESS_RULE_VIOLATED", error.getCode());
    }
}
