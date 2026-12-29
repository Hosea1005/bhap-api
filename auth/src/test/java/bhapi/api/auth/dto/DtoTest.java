package bhapi.api.auth.dto;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.lang.reflect.Constructor;
import java.time.Instant;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;

import bhapi.api.auth.model.AppUser;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;

/** Normalisasi isian dan aturan validasi request, serta bentuk response pengguna. */
class DtoTest {

    private static final ValidatorFactory FACTORY = Validation.buildDefaultValidatorFactory();
    private static final Validator VALIDATOR = FACTORY.getValidator();

    @AfterAll
    static void close() {
        FACTORY.close();
    }

    private static Set<String> invalidFields(Object request) {
        return VALIDATOR.validate(request).stream()
            .map(ConstraintViolation::getPropertyPath).map(Object::toString).collect(Collectors.toSet());
    }

    @Test
    void nomorHpDinormalisasi() {
        assertNull(PhoneNumbers.normalize(null));
        assertNull(PhoneNumbers.normalize("   "));
        assertNull(PhoneNumbers.normalize("+"));
        assertEquals("6281234567890", PhoneNumbers.normalize(" +62 812-3456-7890 "));
        assertEquals("08123", PhoneNumbers.normalize("0812 3"));
    }

    @Test
    void phoneNumbersTidakBisaDiinstansiasi() throws Exception {
        Constructor<PhoneNumbers> constructor = PhoneNumbers.class.getDeclaredConstructor();
        constructor.setAccessible(true);
        constructor.newInstance();
    }

    @Test
    void registerMenormalisasiDanMemvalidasi() {
        RegisterRequest request = new RegisterRequest("  Andi  ", " ANDI@Example.com ", "rahasia123", "0812-3456-78");
        assertEquals("Andi", request.name());
        assertEquals("andi@example.com", request.email());
        assertEquals("0812345678", request.phone());
        assertTrue(invalidFields(request).isEmpty());

        RegisterRequest empty = new RegisterRequest(null, null, null, null);
        assertNull(empty.name());
        assertEquals(Set.of("name", "email", "password"), invalidFields(empty));
        assertEquals(Set.of("email", "password", "phone"),
            invalidFields(new RegisterRequest("Andi", "bukan-email", "pendek", "12")));
    }

    @Test
    void loginMenormalisasiEmail() {
        assertEquals("andi@example.com", new LoginRequest(" Andi@Example.COM ", "x").email());
        assertNull(new LoginRequest(null, "x").email());
        assertEquals(Set.of("email", "password"), invalidFields(new LoginRequest("", "")));
    }

    @Test
    void createUserMenormalisasiDanMembatasiPeran() {
        CreateUserRequest request = new CreateUserRequest(" Staf ", " STAF@x.id ", null, " 0812 3456 ", "STAFF", 3L);
        assertEquals("Staf", request.name());
        assertEquals("staf@x.id", request.email());
        assertEquals("08123456", request.phone());
        assertTrue(invalidFields(request).isEmpty());

        assertNull(new CreateUserRequest(null, null, null, null, null, null).name());
        assertEquals(Set.of("role", "branchesId", "password"),
            invalidFields(new CreateUserRequest("Staf", "s@x.id", "pendek", null, "NASABAH", 0L)));
    }

    @Test
    void requestLainnya() {
        assertEquals(Set.of("currentPassword", "newPassword"), invalidFields(new ChangePasswordRequest("", "pendek")));
        assertEquals(Set.of("dataConsent"), invalidFields(new ConsentRequest(null)));
        assertEquals(Set.of("role"), invalidFields(new SetUserRoleRequest("SUPER")));
        assertTrue(invalidFields(new SetUserRoleRequest("NASABAH")).isEmpty());
        assertEquals(Set.of("isActive"), invalidFields(new SetUserStatusRequest(null)));
        assertEquals("r", new RefreshRequest("r").refreshToken());
    }

    @Test
    void updateProfileMenandaiIsianYangDikirim() {
        UpdateProfileRequest empty = new UpdateProfileRequest();
        assertFalse(empty.isAnyFieldPresent());
        assertFalse(empty.isPreferredBranchSet());
        assertEquals(Set.of("anyFieldPresent"), invalidFields(empty));

        UpdateProfileRequest name = new UpdateProfileRequest();
        name.setName("  Nama  ");
        assertEquals("Nama", name.getName());
        assertTrue(name.isAnyFieldPresent());
        name.setName(null);
        assertNull(name.getName());

        UpdateProfileRequest phone = new UpdateProfileRequest();
        phone.setPhone("0812-3456-78");
        assertEquals("0812345678", phone.getPhone());
        assertTrue(phone.isAnyFieldPresent());

        UpdateProfileRequest branch = new UpdateProfileRequest();
        branch.setPreferredBranchesId(null);
        assertTrue(branch.isPreferredBranchSet());
        assertTrue(branch.isAnyFieldPresent());
        assertNull(branch.getPreferredBranchesId());
        branch.setPreferredBranchesId(-1L);
        assertEquals(Set.of("preferredBranchesId"), invalidFields(branch));
    }

    @Test
    void updateUserMenandaiIsianYangDikirim() {
        UpdateUserRequest empty = new UpdateUserRequest();
        assertFalse(empty.isAnyFieldPresent());

        UpdateUserRequest role = new UpdateUserRequest();
        role.setRole("APPROVER");
        assertEquals("APPROVER", role.getRole());
        assertTrue(role.isAnyFieldPresent());
        assertFalse(role.isBranchSet());

        UpdateUserRequest branch = new UpdateUserRequest();
        branch.setBranchesId(4L);
        assertEquals(4L, branch.getBranchesId());
        assertTrue(branch.isBranchSet());
        assertTrue(branch.isAnyFieldPresent());
        branch.setRole("NASABAH");
        assertEquals(Set.of("role"), invalidFields(branch));
    }

    @Test
    void userResponseNamaPanggilanDanCabang() {
        assertNull(UserResponse.nickname(null));
        assertNull(UserResponse.nickname("  "));
        assertEquals("Andi", UserResponse.nickname(" Andi  Pratama "));
        assertEquals("Budi", UserResponse.nickname("SIM Budi Santoso"));
        assertEquals("SIM", UserResponse.nickname("SIM"));

        AppUser user = new AppUser();
        user.setId(7L);
        user.setName("Andi Pratama");
        user.setEmail("andi@example.com");
        user.setRole("NASABAH");
        user.setIsActive(0);
        user.setBranchesId(3L);
        user.setDataConsentAt(Instant.parse("2026-12-29T00:00:00Z"));
        user.setInvitationStatus("PENDING");

        UserResponse response = UserResponse.from(user);
        assertEquals(7L, response.appUsersId());
        assertEquals("Andi", response.nickname());
        assertFalse(response.isActive());
        assertEquals(Map.of("branchesId", 3L), response.branch());
        assertNull(response.preferredBranch());
        assertEquals("PENDING", response.invitationStatus());
    }

    @Test
    void apiErrorMengambilTraceIdDariMdc() {
        MDC.put("traceId", "trace-7");
        try {
            assertEquals("trace-7", new ApiError("X", "m").traceId());
            assertNull(new ApiError("X", "m").details());
            assertEquals(1, new ApiError("X", "m", java.util.List.of(Map.of("field", "a"))).details().size());
        } finally {
            MDC.clear();
        }
        assertNull(new ApiError("X", "m").traceId());
    }
}
