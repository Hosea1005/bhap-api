package bhapi.api.auth.controller;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.data.domain.Page;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import bhapi.api.auth.dto.ChangePasswordRequest;
import bhapi.api.auth.dto.ConsentRequest;
import bhapi.api.auth.dto.UpdateUserRequest;
import bhapi.api.auth.dto.CreateUserRequest;
import bhapi.api.auth.dto.SetUserRoleRequest;
import bhapi.api.auth.dto.SetUserStatusRequest;
import bhapi.api.auth.dto.UpdateProfileRequest;
import bhapi.api.auth.dto.UserResponse;
import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.security.CurrentUser;
import bhapi.api.auth.security.Roles;
import bhapi.api.auth.service.BranchDirectory;
import bhapi.api.auth.service.UserService;
import bhapi.api.auth.service.WondrProfileService;
import jakarta.validation.Valid;

/**
 * /api/v1/users/** -- dipindah dari bhap-api. Path, status, dan bentuk
 * response sama persis dengan versi Node (user.routes.js), jadi klien tidak
 * perlu berubah: API Gateway yang mengarahkan path ini ke service auth.
 *
 * Semua endpoint wajib login (@CurrentUser); endpoint ADMIN memakai
 * @CurrentUser(roles = ADMIN). Urutan pemeriksaan sama dengan Node:
 * autentikasi -> otorisasi peran -> validasi -> aturan bisnis.
 */
@RestController
@RequestMapping("/api/v1/users")
public class UserController {

    private final UserService userService;
    private final BranchDirectory branches;
    private final WondrProfileService wondrProfiles;

    public UserController(UserService userService, BranchDirectory branches, WondrProfileService wondrProfiles) {
        this.userService = userService;
        this.branches = branches;
        this.wondrProfiles = wondrProfiles;
    }

    private UserResponse view(AppUser user) {
        return UserResponse.from(user, branches::summary);
    }

    // ------------------------------------------------------------------ akun sendiri

    @GetMapping("/me")
    public Map<String, Object> me(@CurrentUser AppUser me) {
        return Map.of("data", view(me));
    }

    @PatchMapping("/me")
    public Map<String, Object> updateMe(@CurrentUser AppUser me, @Valid @RequestBody UpdateProfileRequest body) {
        return Map.of("data", view(userService.updateMyProfile(me, body)));
    }

    /** C1. Hanya nasabah: persetujuan berbagi data wondr -> BHAP. */
    @PatchMapping("/me/consent")
    public Map<String, Object> setConsent(@CurrentUser(roles = Roles.NASABAH) AppUser me,
                                          @Valid @RequestBody ConsentRequest body) {
        AppUser user = userService.setDataConsent(me, body.dataConsent());
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("dataConsentAt", user.getDataConsentAt());
        return Map.of("data", data);
    }

    /** B3. 403 CONSENT_REQUIRED sebelum C1 disetujui. */
    @GetMapping("/me/wondr-profile")
    public Map<String, Object> wondrProfile(@CurrentUser(roles = Roles.NASABAH) AppUser me) {
        return Map.of("data", wondrProfiles.profileOf(me));
    }

    @PatchMapping("/me/password")
    public Map<String, Object> changePassword(@CurrentUser AppUser me, @Valid @RequestBody ChangePasswordRequest body) {
        userService.changePassword(me, body.currentPassword(), body.newPassword());
        // Semua sesi lain ikut dicabut; sesi ini tetap jalan sampai access token habis.
        return Map.of("data", Map.of("message", "Kata sandi berhasil diubah."));
    }

    // ------------------------------------------------------------------ administrasi (ADMIN)

    /**
     * Query string divalidasi manual (bukan @Valid) supaya pesannya sama
     * dengan versi Node dan pageSize di atas batas dipotong, bukan ditolak.
     */
    @GetMapping
    public Map<String, Object> listUsers(
        @CurrentUser(roles = Roles.ADMIN) AppUser actor,
        @RequestParam(required = false) String page,
        @RequestParam(required = false) String pageSize,
        @RequestParam(required = false) String role,
        @RequestParam(required = false) String isActive,
        @RequestParam(required = false) String q
    ) {
        if (role != null && !Roles.ALL.contains(role)) {
            throw ApiException.validation("Peran harus ADMIN, STAFF, APPROVER, CREDIT_ADMIN, atau NASABAH.");
        }
        Boolean active = null;
        if (isActive != null) {
            if (!"true".equals(isActive) && !"false".equals(isActive)) {
                throw ApiException.validation("isActive harus true atau false.");
            }
            active = Boolean.valueOf(isActive);
        }
        String search = q == null ? null : q.trim();
        if (search != null && (search.isEmpty() || search.length() > 100)) {
            throw ApiException.validation("q harus 1-100 karakter.");
        }

        // Sama dengan readPagination di bhap-api: pageSize di atas batas dipotong.
        int p = Math.max(1, toInt(page, 1));
        int size = Math.min(UserService.MAX_PAGE_SIZE, Math.max(1, toInt(pageSize, UserService.DEFAULT_PAGE_SIZE)));

        Page<AppUser> result = userService.listUsers(role, active, search, p, size);
        List<UserResponse> items = result.getContent().stream().map(this::view).toList();

        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("page", p);
        meta.put("pageSize", size);
        meta.put("total", result.getTotalElements());
        meta.put("totalPages", Math.max(1, (int) Math.ceil(result.getTotalElements() / (double) size)));

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("data", items);
        body.put("meta", meta);
        return body;
    }

    @PostMapping
    public ResponseEntity<Map<String, Object>> createUser(@CurrentUser(roles = Roles.ADMIN) AppUser actor, @Valid @RequestBody CreateUserRequest body) {
        return ResponseEntity.status(201).body(Map.of("data", view(userService.createUser(actor, body))));
    }

    @PatchMapping("/{id}/role")
    public Map<String, Object> setUserRole(@CurrentUser(roles = Roles.ADMIN) AppUser actor, @PathVariable("id") String id,
                                           @Valid @RequestBody SetUserRoleRequest body) {
        return Map.of("data", view(userService.changeUserRole(actor, parseId(id), body.role())));
    }

    /** B7: ubah peran dan/atau cabang petugas. */
    @PatchMapping("/{id}")
    public Map<String, Object> updateUser(@CurrentUser(roles = Roles.ADMIN) AppUser actor, @PathVariable("id") String id,
                                          @Valid @RequestBody UpdateUserRequest body) {
        return Map.of("data", view(userService.updateUser(actor, parseId(id), body)));
    }

    @PatchMapping("/{id}/status")
    public Map<String, Object> setUserStatus(@CurrentUser(roles = Roles.ADMIN) AppUser actor, @PathVariable("id") String id,
                                             @Valid @RequestBody SetUserStatusRequest body) {
        return Map.of("data", view(userService.setUserStatus(actor, parseId(id), body.isActive())));
    }

    // ------------------------------------------------------------------ util

    private static long parseId(String raw) {
        try {
            long id = Long.parseLong(raw);
            if (id > 0) return id;
        } catch (NumberFormatException ignored) {
            // jatuh ke error di bawah
        }
        throw ApiException.validation("id harus bilangan bulat positif.");
    }

    private static int toInt(String raw, int fallback) {
        if (raw == null) return fallback;
        try {
            return Integer.parseInt(raw.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }
}
