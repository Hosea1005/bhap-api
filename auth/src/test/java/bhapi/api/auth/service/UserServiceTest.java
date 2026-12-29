package bhapi.api.auth.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.security.crypto.password.PasswordEncoder;

import bhapi.api.auth.dto.CreateUserRequest;
import bhapi.api.auth.dto.UpdateProfileRequest;
import bhapi.api.auth.dto.UpdateUserRequest;
import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.model.AppUserRepository;
import bhapi.api.auth.security.Roles;
import jakarta.persistence.EntityManager;

/** Seluruh aturan UserService: akun, profil, kata sandi, persetujuan data, dan menu admin. */
class UserServiceTest {

    private final AppUserRepository users = mock(AppUserRepository.class);
    private final PasswordEncoder passwords = mock(PasswordEncoder.class);
    private final EntityManager entityManager = mock(EntityManager.class);
    private final RefreshTokenStore refreshTokens = mock(RefreshTokenStore.class);
    private final BranchDirectory branches = mock(BranchDirectory.class);
    private final UserAuditLog audit = mock(UserAuditLog.class);
    private final UserService service = new UserService(users, passwords, entityManager, refreshTokens, branches, audit);

    private static AppUser user(long id, String role) {
        AppUser user = new AppUser();
        user.setId(id);
        user.setRole(role);
        user.setName("User " + id);
        user.setEmail("user" + id + "@example.com");
        user.setPasswordHash("hash");
        user.setIsActive(1);
        return user;
    }

    private final AppUser admin = user(1, Roles.ADMIN);

    private void branch(long id, boolean active) {
        when(branches.find(id)).thenReturn(Optional.of(new BranchDirectory.Branch(id, "KC " + id, active)));
    }

    private void exists(AppUser user) {
        when(users.findById(user.getId())).thenReturn(Optional.of(user));
    }

    // ---- createAccount -------------------------------------------------------------

    @Test
    void createAccountMenyimpanAkunAktifDenganPasswordTerhash() {
        when(passwords.encode("rahasia123")).thenReturn("bcrypt");

        AppUser user = service.createAccount("  Andi  ", "andi@example.com", "rahasia123", "  ", Roles.NASABAH);

        assertEquals("Andi", user.getName());
        assertEquals("bcrypt", user.getPasswordHash());
        assertNull(user.getInvitationStatus());
        assertNull(user.getPhone());
        assertEquals(1, user.getIsActive());
        verify(users).saveAndFlush(user);
        verify(entityManager).refresh(user);
    }

    @Test
    void createAccountTanpaPasswordMenjadiUndanganDenganRahasiaAcak() {
        when(passwords.encode(any())).thenAnswer(inv -> "bcrypt:" + inv.getArgument(0));

        AppUser first = service.createAccount("Budi", "b@example.com", null, " 0812 ", Roles.STAFF);
        AppUser second = service.createAccount("Budi", "c@example.com", null, null, Roles.STAFF);

        assertEquals(UserService.INVITATION_PENDING, first.getInvitationStatus());
        assertEquals("0812", first.getPhone());
        assertNull(second.getPhone());
        assertNotEquals(first.getPasswordHash(), second.getPasswordHash());
    }

    @Test
    void createAccountEmailSudahAdaDitolakSebelumMenyimpan() {
        when(users.findByEmail("andi@example.com")).thenReturn(Optional.of(user(5, Roles.NASABAH)));

        assertEquals("DUPLICATE", assertThrows(ApiException.class,
            () -> service.createAccount("Andi", "andi@example.com", "x", null, Roles.NASABAH)).getCode());
        verify(users, never()).saveAndFlush(any());
    }

    @Test
    void createAccountBalapanUniqueConstraintMenjadiDuplicate() {
        when(users.saveAndFlush(any())).thenThrow(new DataIntegrityViolationException("gagal",
            new RuntimeException("wrapper", new RuntimeException("ORA-00001: unique constraint violated"))));

        assertEquals("DUPLICATE", assertThrows(ApiException.class,
            () -> service.createAccount("Andi", "andi@example.com", "x", null, Roles.NASABAH)).getCode());
    }

    @Test
    void createAccountPelanggaranIntegritasLainDiteruskan() {
        DataIntegrityViolationException other = new DataIntegrityViolationException("ORA-01400: cannot insert NULL",
            new RuntimeException((String) null));
        when(users.saveAndFlush(any())).thenThrow(other);

        assertSame(other, assertThrows(DataIntegrityViolationException.class,
            () -> service.createAccount("Andi", "andi@example.com", "x", null, Roles.NASABAH)));
    }

    // ---- createUser ----------------------------------------------------------------

    @Test
    void createUserPetugasWajibCabangAktif() {
        ApiException noBranch = assertThrows(ApiException.class, () ->
            service.createUser(admin, new CreateUserRequest("Staf", "s@example.com", null, null, Roles.STAFF, null)));
        assertEquals("branchesId", noBranch.getField());

        branch(9, false);
        assertEquals("branchesId", assertThrows(ApiException.class, () ->
            service.createUser(admin, new CreateUserRequest("Staf", "s@example.com", null, null, Roles.STAFF, 9L))).getField());

        when(branches.find(404L)).thenReturn(Optional.empty());
        assertThrows(ApiException.class, () ->
            service.createUser(admin, new CreateUserRequest("Staf", "s@example.com", null, null, Roles.STAFF, 404L)));
        verify(users, never()).saveAndFlush(any());
    }

    @Test
    void createUserBerhasilMencatatAuditPeranDanCabang() {
        branch(3, true);
        when(passwords.encode(any())).thenReturn("bcrypt");
        when(users.saveAndFlush(any())).thenAnswer(inv -> {
            inv.<AppUser>getArgument(0).setId(50L);
            return inv.getArgument(0);
        });

        AppUser created = service.createUser(admin,
            new CreateUserRequest("Analis", "analis@example.com", null, null, Roles.STAFF, 3L));

        assertEquals(3L, created.getBranchesId());
        verify(audit).record(50L, "role", null, Roles.STAFF, 1L);
        verify(audit).record(50L, "branchesId", null, 3L, 1L);
    }

    @Test
    void createUserAdminTanpaCabangDiperbolehkan() {
        when(passwords.encode(any())).thenReturn("bcrypt");
        when(users.saveAndFlush(any())).thenAnswer(inv -> {
            inv.<AppUser>getArgument(0).setId(51L);
            return inv.getArgument(0);
        });
        AppUser created = service.createUser(admin,
            new CreateUserRequest("Admin Dua", "admin2@example.com", "rahasia123", null, Roles.ADMIN, null));
        assertNull(created.getBranchesId());
        verifyNoInteractions(branches);
    }

    // ---- updateMyProfile ------------------------------------------------------------

    @Test
    void updateMyProfileMengubahHanyaIsianYangDikirim() {
        AppUser me = user(7, Roles.NASABAH);
        me.setPhone("0811111111");
        exists(me);
        UpdateProfileRequest request = new UpdateProfileRequest();
        request.setName("Nama Baru");

        AppUser result = service.updateMyProfile(me, request);

        assertEquals("Nama Baru", result.getName());
        assertEquals("0811111111", result.getPhone());
        assertNotNull(result.getUpdatedAt());
    }

    @Test
    void updateMyProfileNamaKosongDiabaikanDanTeleponDiganti() {
        AppUser me = user(7, Roles.NASABAH);
        exists(me);
        UpdateProfileRequest request = new UpdateProfileRequest();
        request.setName("");
        request.setPhone("0899999999");

        AppUser result = service.updateMyProfile(me, request);
        assertEquals("User 7", result.getName());
        assertEquals("0899999999", result.getPhone());
    }

    @Test
    void updateMyProfileCabangFavoritDiperiksaAtauDikosongkan() {
        AppUser me = user(7, Roles.NASABAH);
        me.setPreferredBranchesId(2L);
        exists(me);

        UpdateProfileRequest clear = new UpdateProfileRequest();
        clear.setPreferredBranchesId(null);
        assertNull(service.updateMyProfile(me, clear).getPreferredBranchesId());

        branch(4, true);
        UpdateProfileRequest set = new UpdateProfileRequest();
        set.setPreferredBranchesId(4L);
        assertEquals(4L, service.updateMyProfile(me, set).getPreferredBranchesId());

        branch(9, false);
        UpdateProfileRequest inactive = new UpdateProfileRequest();
        inactive.setPreferredBranchesId(9L);
        assertEquals("preferredBranchesId",
            assertThrows(ApiException.class, () -> service.updateMyProfile(me, inactive)).getField());
    }

    @Test
    void penggunaYangSudahDihapusMendapatNotFound() {
        AppUser ghost = user(404, Roles.NASABAH);
        when(users.findById(404L)).thenReturn(Optional.empty());

        assertEquals("NOT_FOUND", assertThrows(ApiException.class,
            () -> service.updateMyProfile(ghost, new UpdateProfileRequest())).getCode());
        assertEquals("NOT_FOUND", assertThrows(ApiException.class,
            () -> service.changePassword(ghost, "a", "b")).getCode());
        assertEquals("NOT_FOUND", assertThrows(ApiException.class,
            () -> service.setDataConsent(ghost, true)).getCode());
        assertEquals("NOT_FOUND", assertThrows(ApiException.class,
            () -> service.setUserStatus(admin, 404L, true)).getCode());
        assertEquals("NOT_FOUND", assertThrows(ApiException.class,
            () -> service.changeUserRole(admin, 404L, Roles.STAFF)).getCode());
        assertEquals("NOT_FOUND", assertThrows(ApiException.class,
            () -> service.updateUser(admin, 404L, new UpdateUserRequest())).getCode());
    }

    // ---- changePassword ------------------------------------------------------------

    @Test
    void changePasswordLamaSalahDitolak() {
        AppUser me = user(7, Roles.NASABAH);
        exists(me);
        when(passwords.matches("salah", "hash")).thenReturn(false);

        assertEquals("VALIDATION_FAILED", assertThrows(ApiException.class,
            () -> service.changePassword(me, "salah", "baru12345")).getCode());
        verifyNoInteractions(refreshTokens);
    }

    @Test
    void changePasswordBerhasilMencabutSemuaSesi() {
        AppUser me = user(7, Roles.NASABAH);
        exists(me);
        when(passwords.matches("lama", "hash")).thenReturn(true);
        when(passwords.encode("baru12345")).thenReturn("bcrypt-baru");

        service.changePassword(me, "lama", "baru12345");

        assertEquals("bcrypt-baru", me.getPasswordHash());
        verify(refreshTokens).revokeAll(7L);
    }

    // ---- setDataConsent ------------------------------------------------------------

    @Test
    void persetujuanDataPertamaKaliMencatatWaktu() {
        AppUser me = user(7, Roles.NASABAH);
        exists(me);
        assertNotNull(service.setDataConsent(me, true).getDataConsentAt());
    }

    @Test
    void persetujuanUlangTidakMenggantiWaktuAwal() {
        AppUser me = user(7, Roles.NASABAH);
        Instant first = Instant.parse("2026-01-01T00:00:00Z");
        me.setDataConsentAt(first);
        exists(me);
        assertEquals(first, service.setDataConsent(me, true).getDataConsentAt());
    }

    @Test
    void menarikPersetujuanMengosongkanWaktu() {
        AppUser me = user(7, Roles.NASABAH);
        me.setDataConsentAt(Instant.now());
        exists(me);
        assertNull(service.setDataConsent(me, false).getDataConsentAt());
    }

    // ---- listUsers -----------------------------------------------------------------

    @Test
    void listTanpaPencarianMemakaiQueryBerhalamanDanFilterAktif() {
        Page<AppUser> page = new PageImpl<>(List.of());
        when(users.search(eq(Roles.STAFF), eq(1), any(Pageable.class))).thenReturn(page);
        assertSame(page, service.listUsers(Roles.STAFF, true, null, 2, 10));

        ArgumentCaptor<Pageable> pageable = ArgumentCaptor.forClass(Pageable.class);
        verify(users).search(eq(Roles.STAFF), eq(1), pageable.capture());
        assertEquals(1, pageable.getValue().getPageNumber());
        assertEquals(10, pageable.getValue().getPageSize());
        assertEquals("createdAt: DESC,id: DESC", pageable.getValue().getSort().toString());

        when(users.search(eq(null), eq(0), any(Pageable.class))).thenReturn(page);
        service.listUsers(null, false, "  ", 1, 20);
        when(users.search(eq(null), eq(null), any(Pageable.class))).thenReturn(page);
        service.listUsers(null, null, null, 1, 20);
        verify(users).search(eq(null), eq(0), any(Pageable.class));
        verify(users).search(eq(null), eq(null), any(Pageable.class));
    }

    @Test
    void pencarianNamaAtauEmailTanpaBedaHurufDenganPaging() {
        List<AppUser> all = new ArrayList<>();
        for (int i = 1; i <= 5; i++) all.add(user(i, Roles.STAFF));
        all.get(0).setName("Siti Aminah");
        all.get(1).setName(null);
        all.get(1).setEmail("siti.b@example.com");
        all.get(2).setName("Siti Cahya");
        all.get(3).setEmail(null);
        when(users.searchAll(Roles.STAFF, null)).thenReturn(all);

        Page<AppUser> first = service.listUsers(Roles.STAFF, null, " siti ", 1, 2);
        assertEquals(3, first.getTotalElements());
        assertEquals(List.of(1L, 2L), first.getContent().stream().map(AppUser::getId).toList());

        Page<AppUser> second = service.listUsers(Roles.STAFF, null, "SITI", 2, 2);
        assertEquals(List.of(3L), second.getContent().stream().map(AppUser::getId).toList());

        assertEquals(0, service.listUsers(Roles.STAFF, null, "siti", 9, 2).getContent().size());
    }

    // ---- setUserStatus -------------------------------------------------------------

    @Test
    void adminTidakBisaMenonaktifkanDirinyaSendiri() {
        assertEquals("BUSINESS_RULE_VIOLATED",
            assertThrows(ApiException.class, () -> service.setUserStatus(admin, 1L, false)).getCode());
    }

    @Test
    void menonaktifkanPenggunaMencabutSesiDanMencatatAudit() {
        AppUser target = user(8, Roles.STAFF);
        exists(target);

        AppUser result = service.setUserStatus(admin, 8L, false);

        assertEquals(0, result.getIsActive());
        verify(audit).record(8L, "isActive", true, false, 1L);
        verify(refreshTokens).revokeAll(8L);
    }

    @Test
    void mengaktifkanPenggunaTidakMencabutSesi() {
        AppUser target = user(8, Roles.STAFF);
        target.setIsActive(0);
        exists(target);
        exists(admin);

        assertEquals(1, service.setUserStatus(admin, 8L, true).getIsActive());
        // Admin boleh "mengaktifkan" dirinya sendiri (tidak mengunci diri).
        service.setUserStatus(admin, 1L, true);
        verify(refreshTokens, never()).revokeAll(anyLong());
    }

    // ---- changeUserRole ------------------------------------------------------------

    @Test
    void adminTidakBisaMengubahPerannyaSendiri() {
        assertEquals("BUSINESS_RULE_VIOLATED",
            assertThrows(ApiException.class, () -> service.changeUserRole(admin, 1L, Roles.STAFF)).getCode());
    }

    @Test
    void peranSamaTidakMengubahApaPun() {
        AppUser target = user(8, Roles.STAFF);
        exists(target);
        assertSame(target, service.changeUserRole(admin, 8L, Roles.STAFF));
        verifyNoInteractions(audit);
    }

    @Test
    void nasabahDenganPengajuanTidakBisaDiubahPerannya() {
        AppUser target = user(8, Roles.NASABAH);
        exists(target);
        when(users.countApplicationsByUser(8L)).thenReturn(2L);

        assertEquals("BUSINESS_RULE_VIOLATED",
            assertThrows(ApiException.class, () -> service.changeUserRole(admin, 8L, Roles.ADMIN)).getCode());
    }

    @Test
    void nasabahTanpaPengajuanBisaMenjadiAdmin() {
        AppUser target = user(8, Roles.NASABAH);
        exists(target);
        when(users.countApplicationsByUser(8L)).thenReturn(0L);

        assertEquals(Roles.ADMIN, service.changeUserRole(admin, 8L, Roles.ADMIN).getRole());
        verify(audit).record(8L, "role", Roles.NASABAH, Roles.ADMIN, 1L);
    }

    @Test
    void menjadiPetugasCabangWajibSudahPunyaCabang() {
        AppUser target = user(8, Roles.ADMIN);
        exists(target);
        assertEquals("branchesId",
            assertThrows(ApiException.class, () -> service.changeUserRole(admin, 8L, Roles.APPROVER)).getField());
    }

    // ---- updateUser ----------------------------------------------------------------

    private static UpdateUserRequest update(String role, Long branchesId, boolean setBranch) {
        UpdateUserRequest request = new UpdateUserRequest();
        request.setRole(role);
        if (setBranch) request.setBranchesId(branchesId);
        return request;
    }

    @Test
    void akunNasabahTidakDiubahLewatMenuPetugas() {
        exists(user(8, Roles.NASABAH));
        assertEquals("BUSINESS_RULE_VIOLATED",
            assertThrows(ApiException.class, () -> service.updateUser(admin, 8L, update(Roles.STAFF, null, false))).getCode());
    }

    @Test
    void adminTidakBisaMengubahPerannyaSendiriLewatUpdate() {
        exists(admin);
        assertEquals("BUSINESS_RULE_VIOLATED",
            assertThrows(ApiException.class, () -> service.updateUser(admin, 1L, update(Roles.STAFF, 2L, true))).getCode());
    }

    @Test
    void adminBolehMengubahCabangnyaSendiri() {
        exists(admin);
        branch(2, true);
        assertEquals(2L, service.updateUser(admin, 1L, update(null, 2L, true)).getBranchesId());
    }

    @Test
    void pindahCabangMencatatAudit() {
        AppUser target = user(8, Roles.STAFF);
        target.setBranchesId(1L);
        exists(target);
        branch(2, true);

        AppUser result = service.updateUser(admin, 8L, update(null, 2L, true));

        assertEquals(2L, result.getBranchesId());
        assertNotNull(result.getUpdatedAt());
        verify(audit).record(8L, "branchesId", 1L, 2L, 1L);
    }

    @Test
    void petugasTidakBolehKehilanganCabang() {
        AppUser target = user(8, Roles.STAFF);
        target.setBranchesId(1L);
        exists(target);
        assertEquals("branchesId",
            assertThrows(ApiException.class, () -> service.updateUser(admin, 8L, update(null, null, true))).getField());
    }

    @Test
    void adminYangDijadikanAdminLagiBolehTanpaCabang() {
        AppUser target = user(8, Roles.ADMIN);
        target.setBranchesId(5L);
        exists(target);

        AppUser result = service.updateUser(admin, 8L, update(Roles.ADMIN, null, true));
        assertNull(result.getBranchesId());
        verifyNoInteractions(branches);
    }

    @Test
    void ubahPeranDanCabangSekaligus() {
        AppUser target = user(8, Roles.ADMIN);
        exists(target);
        branch(3, true);

        AppUser result = service.updateUser(admin, 8L, update(Roles.CREDIT_ADMIN, 3L, true));
        assertEquals(Roles.CREDIT_ADMIN, result.getRole());
        assertEquals(3L, result.getBranchesId());
    }

    @Test
    void ubahPeranSajaMemakaiCabangYangAda() {
        AppUser target = user(8, Roles.STAFF);
        target.setBranchesId(1L);
        exists(target);

        assertEquals(Roles.APPROVER, service.updateUser(admin, 8L, update(Roles.APPROVER, null, false)).getRole());
        assertEquals(1L, target.getBranchesId());

        // Peran sama tanpa cabang: tidak ada pemeriksaan maupun perubahan.
        assertEquals(Roles.APPROVER, service.updateUser(admin, 8L, update(Roles.APPROVER, null, false)).getRole());
    }

    @Test
    void cabangTidakAktifDitolakSaatUpdate() {
        AppUser target = user(8, Roles.STAFF);
        target.setBranchesId(1L);
        exists(target);
        branch(9, false);
        assertEquals("branchesId",
            assertThrows(ApiException.class, () -> service.updateUser(admin, 8L, update(null, 9L, true))).getField());
    }
}
