package bhapi.api.auth.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import bhapi.api.auth.dto.CreateUserRequest;
import bhapi.api.auth.dto.UpdateProfileRequest;
import bhapi.api.auth.dto.UpdateUserRequest;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.security.Roles;
import bhapi.api.auth.service.BranchDirectory;
import bhapi.api.auth.service.UserService;
import bhapi.api.auth.service.WondrProfileService;

/** /api/v1/users: profil sendiri, persetujuan data, wondr, kata sandi, dan menu admin. */
class UserControllerTest extends ControllerTestSupport {

    private final UserService userService = mock(UserService.class);
    private final BranchDirectory branches = mock(BranchDirectory.class);
    private final WondrProfileService wondr = mock(WondrProfileService.class);
    private MockMvc mvc;
    private AppUser nasabah;
    private AppUser admin;
    private AppUser staff;

    @BeforeEach
    void setUp() {
        mvc = mvc(new UserController(userService, branches, wondr));
        nasabah = signedIn(7, Roles.NASABAH);
        admin = signedIn(1, Roles.ADMIN);
        staff = signedIn(2, Roles.STAFF);
    }

    private static MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder request, String body) {
        return request.contentType(MediaType.APPLICATION_JSON).content(body.replace('\'', '"'));
    }

    // ---- /me ------------------------------------------------------------------------

    @Test
    void profilSendiriUntukSemuaPeran() throws Exception {
        mvc.perform(get("/api/v1/users/me").header("Authorization", bearer(2)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.appUsersId").value(2))
            .andExpect(jsonPath("$.data.role").value("STAFF"));

        mvc.perform(get("/api/v1/users/me"))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void ubahProfilSendiri() throws Exception {
        when(userService.updateMyProfile(eq(nasabah), any(UpdateProfileRequest.class))).thenReturn(nasabah);
        mvc.perform(json(patch("/api/v1/users/me"), "{'name':'Nama Baru','preferredBranchesId':null}")
                .header("Authorization", bearer(7)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.appUsersId").value(7));

        ArgumentCaptor<UpdateProfileRequest> body = ArgumentCaptor.forClass(UpdateProfileRequest.class);
        verify(userService).updateMyProfile(eq(nasabah), body.capture());
        org.junit.jupiter.api.Assertions.assertTrue(body.getValue().isPreferredBranchSet());
    }

    @Test
    void ubahProfilTanpaIsianDitolakDenganFieldKosong() throws Exception {
        mvc.perform(json(patch("/api/v1/users/me"), "{}").header("Authorization", bearer(7)))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.error.message").value("Tidak ada isian yang diubah."))
            .andExpect(jsonPath("$.error.details[0].field").value(""));
        verifyNoInteractions(userService);
    }

    @Test
    void persetujuanDataHanyaUntukNasabah() throws Exception {
        Instant at = Instant.parse("2026-12-29T01:00:00Z");
        AppUser consented = new AppUser();
        consented.setDataConsentAt(at);
        when(userService.setDataConsent(nasabah, true)).thenReturn(consented);

        mvc.perform(json(patch("/api/v1/users/me/consent"), "{'dataConsent':true}").header("Authorization", bearer(7)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.dataConsentAt").exists());

        when(userService.setDataConsent(nasabah, false)).thenReturn(new AppUser());
        mvc.perform(json(patch("/api/v1/users/me/consent"), "{'dataConsent':false}").header("Authorization", bearer(7)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.dataConsentAt").isEmpty());

        mvc.perform(json(patch("/api/v1/users/me/consent"), "{'dataConsent':true}").header("Authorization", bearer(2)))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.error.code").value("ROLE_FORBIDDEN"));

        mvc.perform(json(patch("/api/v1/users/me/consent"), "{}").header("Authorization", bearer(7)))
            .andExpect(status().isBadRequest());
    }

    @Test
    void profilWondrHanyaUntukNasabah() throws Exception {
        when(wondr.profileOf(nasabah)).thenReturn(Map.of("nikMasked", "3201 •••• •••• 0004"));
        mvc.perform(get("/api/v1/users/me/wondr-profile").header("Authorization", bearer(7)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.nikMasked").value("3201 •••• •••• 0004"));

        mvc.perform(get("/api/v1/users/me/wondr-profile").header("Authorization", bearer(1)))
            .andExpect(status().isForbidden());
    }

    @Test
    void gantiKataSandi() throws Exception {
        mvc.perform(json(patch("/api/v1/users/me/password"), "{'currentPassword':'lama','newPassword':'baru12345'}")
                .header("Authorization", bearer(7)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.message").value("Kata sandi berhasil diubah."));
        verify(userService).changePassword(nasabah, "lama", "baru12345");

        mvc.perform(json(patch("/api/v1/users/me/password"), "{'currentPassword':'lama','newPassword':'pendek'}")
                .header("Authorization", bearer(7)))
            .andExpect(status().isBadRequest());
    }

    // ---- daftar pengguna (admin) ------------------------------------------------------

    @Test
    void daftarPenggunaHanyaAdmin() throws Exception {
        mvc.perform(get("/api/v1/users").header("Authorization", bearer(2)))
            .andExpect(status().isForbidden());
        verifyNoInteractions(userService);
    }

    @Test
    void daftarPenggunaDenganFilterDanMeta() throws Exception {
        when(userService.listUsers(Roles.STAFF, true, "siti", 2, 10))
            .thenReturn(new PageImpl<>(List.of(staff), PageRequest.of(1, 10), 11));

        mvc.perform(get("/api/v1/users").header("Authorization", bearer(1))
                .param("page", "2").param("pageSize", "10").param("role", "STAFF")
                .param("isActive", "true").param("q", "  siti  "))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data[0].appUsersId").value(2))
            .andExpect(jsonPath("$.meta.page").value(2))
            .andExpect(jsonPath("$.meta.pageSize").value(10))
            .andExpect(jsonPath("$.meta.total").value(11))
            .andExpect(jsonPath("$.meta.totalPages").value(2));
    }

    @Test
    void halamanTidakSahMemakaiDefaultDanUkuranDibatasi() throws Exception {
        when(userService.listUsers(isNull(), any(), isNull(), anyInt(), anyInt())).thenReturn(new PageImpl<>(List.of()));

        mvc.perform(get("/api/v1/users").header("Authorization", bearer(1))
                .param("page", "abc").param("pageSize", "1000").param("isActive", "false"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.meta.page").value(1))
            .andExpect(jsonPath("$.meta.pageSize").value(100))
            .andExpect(jsonPath("$.meta.totalPages").value(1));
        verify(userService).listUsers(null, false, null, 1, 100);

        mvc.perform(get("/api/v1/users").header("Authorization", bearer(1)).param("page", "-3").param("pageSize", " 0 "))
            .andExpect(jsonPath("$.meta.page").value(1))
            .andExpect(jsonPath("$.meta.pageSize").value(1));

        mvc.perform(get("/api/v1/users").header("Authorization", bearer(1)))
            .andExpect(jsonPath("$.meta.pageSize").value(20));
    }

    @Test
    void filterTidakSahDitolak() throws Exception {
        Map<String, String> invalid = new LinkedHashMap<>();
        invalid.put("role", "SUPERADMIN");
        invalid.put("isActive", "ya");
        invalid.put("q", "   ");
        for (Map.Entry<String, String> param : invalid.entrySet()) {
            mvc.perform(get("/api/v1/users").header("Authorization", bearer(1)).param(param.getKey(), param.getValue()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VALIDATION_FAILED"));
        }
        mvc.perform(get("/api/v1/users").header("Authorization", bearer(1)).param("q", "x".repeat(101)))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.error.message").value("q harus 1-100 karakter."));
        verifyNoInteractions(userService);
    }

    // ---- kelola pengguna (admin) ------------------------------------------------------

    @Test
    void buatPetugas201() throws Exception {
        when(userService.createUser(eq(admin), any(CreateUserRequest.class))).thenReturn(staff);
        mvc.perform(json(post("/api/v1/users"), "{'name':'Staf Baru','email':'staf@example.com','role':'STAFF','branchesId':3}")
                .header("Authorization", bearer(1)))
            .andExpect(status().isCreated())
            .andExpect(jsonPath("$.data.appUsersId").value(2));

        mvc.perform(json(post("/api/v1/users"), "{'name':'Staf Baru','email':'staf@example.com','role':'NASABAH'}")
                .header("Authorization", bearer(1)))
            .andExpect(status().isBadRequest());
    }

    @Test
    void ubahPeranCabangDanStatus() throws Exception {
        when(userService.changeUserRole(admin, 2L, Roles.APPROVER)).thenReturn(staff);
        mvc.perform(json(patch("/api/v1/users/2/role"), "{'role':'APPROVER'}").header("Authorization", bearer(1)))
            .andExpect(status().isOk());

        when(userService.updateUser(eq(admin), eq(2L), any(UpdateUserRequest.class))).thenReturn(staff);
        mvc.perform(json(patch("/api/v1/users/2"), "{'branchesId':4}").header("Authorization", bearer(1)))
            .andExpect(status().isOk());

        when(userService.setUserStatus(admin, 2L, false)).thenReturn(staff);
        mvc.perform(json(patch("/api/v1/users/2/status"), "{'isActive':false}").header("Authorization", bearer(1)))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.appUsersId").value(2));
    }

    @Test
    void idBukanBilanganBulatPositifDitolak() throws Exception {
        for (String id : new String[] { "abc", "0", "-1" }) {
            mvc.perform(json(patch("/api/v1/users/" + id + "/status"), "{'isActive':true}").header("Authorization", bearer(1)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.message").value("id harus bilangan bulat positif."));
        }
        verify(userService, org.mockito.Mockito.never()).setUserStatus(any(), anyLong(), org.mockito.ArgumentMatchers.anyBoolean());
    }
}
