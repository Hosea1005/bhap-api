package bhapi.api.auth.service;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Locale;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bhapi.api.auth.dto.CreateUserRequest;
import bhapi.api.auth.dto.UpdateProfileRequest;
import bhapi.api.auth.dto.UpdateUserRequest;
import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.model.AppUserRepository;
import bhapi.api.auth.security.Roles;
import jakarta.persistence.EntityManager;

/**
 * Manajemen akun: profil sendiri, ganti password, dan administrasi user oleh
 * ADMIN. Dipindah dari bhap-api (userService.js + authService.js) supaya
 * gry_app_users hanya punya SATU service penulis: service ini.
 *
 * Aturan bisnisnya disalin apa adanya dari versi Node, termasuk alasannya.
 * Log hanya memuat id dan peran -- tidak pernah email, nama, atau password.
 */
@Service
public class UserService {

    /** Sama dengan PAGINATION di bhap-api (config/http.js). */
    public static final int DEFAULT_PAGE_SIZE = 20;
    public static final int MAX_PAGE_SIZE = 100;

    private static final Logger log = LoggerFactory.getLogger(UserService.class);

    /** B6: akun undangan belum punya kata sandi sampai undangannya diterima. */
    public static final String INVITATION_PENDING = "PENDING";

    private final AppUserRepository users;
    private final PasswordEncoder passwordEncoder;
    private final EntityManager entityManager;
    private final RefreshTokenStore refreshTokens;
    private final BranchDirectory branches;
    private final UserAuditLog audit;
    private final SecureRandom secureRandom = new SecureRandom();

    public UserService(AppUserRepository users, PasswordEncoder passwordEncoder, EntityManager entityManager,
                       RefreshTokenStore refreshTokens, BranchDirectory branches, UserAuditLog audit) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.entityManager = entityManager;
        this.refreshTokens = refreshTokens;
        this.branches = branches;
        this.audit = audit;
    }

    // ------------------------------------------------------------------ pembuatan akun

    /**
     * Satu-satunya jalur membuat akun -- dipakai register mandiri (selalu
     * NASABAH) dan pembuatan akun oleh ADMIN (peran dari input).
     * email harus sudah dinormalkan.
     */
    @Transactional
    public AppUser createAccount(String name, String email, String rawPassword, String phone, String role) {
        users.findByEmail(email).ifPresent(u -> {
            throw ApiException.duplicateEmail();
        });

        AppUser user = new AppUser();
        user.setName(name.trim());
        user.setEmail(email);
        // Tanpa kata sandi (undangan B6): hash dari nilai acak yang tidak
        // pernah diketahui siapa pun, jadi akun belum bisa dipakai login.
        user.setPasswordHash(passwordEncoder.encode(rawPassword != null ? rawPassword : randomSecret()));
        user.setInvitationStatus(rawPassword == null ? INVITATION_PENDING : null);
        user.setRole(role);
        user.setPhone(blankToNull(phone));
        user.setIsActive(1);

        try {
            users.saveAndFlush(user);
        } catch (DataIntegrityViolationException e) {
            // Dua pembuatan bersamaan dengan email sama: keduanya lolos
            // findByEmail, yang kedua ditolak UNIQUE (ORA-00001). Itu 409, bukan 500.
            if (isUniqueViolation(e)) throw ApiException.duplicateEmail();
            throw e;
        }
        // created_at diisi DEFAULT di database; baca ulang supaya response lengkap.
        entityManager.refresh(user);
        return user;
    }

    /**
     * B6: undangan akun petugas/ADMIN. Petugas cabang (STAFF, APPROVER,
     * CREDIT_ADMIN) wajib punya cabang tugas: bhap-api hanya menampilkan
     * pengajuan cabangnya, jadi petugas tanpa cabang tidak melihat apa pun.
     */
    @Transactional
    public AppUser createUser(AppUser actor, CreateUserRequest request) {
        requireBranchForOfficer(request.role(), request.branchesId());
        if (request.branchesId() != null) requireActiveBranch(request.branchesId(), "branchesId");

        AppUser user = createAccount(request.name(), request.email(), request.password(),
            request.phone(), request.role());
        user.setBranchesId(request.branchesId());
        audit.record(user.getId(), "role", null, user.getRole(), actor.getId());
        audit.record(user.getId(), "branchesId", null, user.getBranchesId(), actor.getId());
        log.info("event=user_created userId={} role={} invitation={} byUserId={}",
            user.getId(), user.getRole(), user.getInvitationStatus(), actor.getId());
        return user;
    }

    // ------------------------------------------------------------------ akun sendiri

    /**
     * Field yang tidak dikirim (atau kosong) mempertahankan nilai lama, supaya
     * PATCH parsial tidak diam-diam mengosongkan kolom yang tidak disebut --
     * sama dengan COALESCE di userRepository.updateProfile versi Node.
     */
    @Transactional
    public AppUser updateMyProfile(AppUser me, UpdateProfileRequest request) {
        AppUser user = users.findById(me.getId()).orElseThrow(() -> ApiException.notFound("Pengguna tidak ditemukan."));
        if (request.getName() != null && !request.getName().isEmpty()) user.setName(request.getName());
        if (request.getPhone() != null) user.setPhone(request.getPhone());
        if (request.isPreferredBranchSet()) {
            // null = pilihan cabang dihapus.
            if (request.getPreferredBranchesId() != null) {
                requireActiveBranch(request.getPreferredBranchesId(), "preferredBranchesId");
            }
            user.setPreferredBranchesId(request.getPreferredBranchesId());
        }
        user.setUpdatedAt(Instant.now());
        log.info("event=profile_updated userId={}", user.getId());
        return user;
    }

    /**
     * Password lama tetap wajib meski pemanggil sudah memegang token yang sah:
     * token yang dicuri tidak boleh cukup untuk mengambil alih akun secara
     * permanen.
     */
    @Transactional
    public void changePassword(AppUser me, String currentPassword, String newPassword) {
        AppUser user = users.findById(me.getId()).orElseThrow(() -> ApiException.notFound("Pengguna tidak ditemukan."));
        if (!passwordEncoder.matches(currentPassword, user.getPasswordHash())) {
            log.warn("event=password_change_failed reason=wrong_current_password userId={}", user.getId());
            throw ApiException.validation("Kata sandi lama tidak cocok.");
        }
        user.setPasswordHash(passwordEncoder.encode(newPassword));
        user.setUpdatedAt(Instant.now());
        // Sesi lain (mungkin milik pencuri kata sandi lama) ikut berakhir.
        refreshTokens.revokeAll(user.getId());
        log.info("event=password_changed userId={}", user.getId());
    }

    /**
     * C1: beri / cabut persetujuan berbagi data wondr -> BHAP. Mencabut tidak
     * menghapus pengajuan yang sudah ada; pengajuan baru akan ditolak
     * CONSENT_REQUIRED sampai disetujui lagi.
     */
    @Transactional
    public AppUser setDataConsent(AppUser me, boolean consent) {
        AppUser user = users.findById(me.getId()).orElseThrow(() -> ApiException.notFound("Pengguna tidak ditemukan."));
        if (consent && user.getDataConsentAt() == null) {
            user.setDataConsentAt(Instant.now());
        } else if (!consent) {
            user.setDataConsentAt(null);
        }
        user.setUpdatedAt(Instant.now());
        log.info("event=data_consent_changed userId={} consent={}", user.getId(), consent);
        return user;
    }

    // ------------------------------------------------------------------ administrasi (ADMIN)

    @Transactional(readOnly = true)
    public Page<AppUser> listUsers(String role, Boolean isActive, String q, int page, int pageSize) {
        Integer active = isActive == null ? null : (isActive ? 1 : 0);
        PageRequest pageable = PageRequest.of(page - 1, pageSize,
            Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("id")));
        if (q == null || q.isBlank()) return users.search(role, active, pageable);

        // Nama dan email terenkripsi di database (random IV), jadi LIKE di SQL
        // tidak bisa dipakai: user didekripsi lalu dicocokkan di sini. Cukup
        // untuk jumlah user BHAP; urutan sama dengan query tanpa kata kunci.
        String needle = q.trim().toUpperCase(Locale.ROOT);
        List<AppUser> matches = users.searchAll(role, active).stream()
            .filter(u -> contains(u.getName(), needle) || contains(u.getEmail(), needle))
            .toList();
        int from = (int) Math.min(pageable.getOffset(), matches.size());
        int to = Math.min(from + pageSize, matches.size());
        return new PageImpl<>(matches.subList(from, to), pageable, matches.size());
    }

    @Transactional
    public AppUser setUserStatus(AppUser actor, long targetId, boolean isActive) {
        // ADMIN tidak boleh menonaktifkan dirinya sendiri. Kalau hanya ada satu
        // ADMIN, sistem jadi tidak punya administrator dan hanya bisa diperbaiki
        // lewat SQL langsung ke database.
        if (actor.getId() == targetId && !isActive) {
            throw ApiException.businessRule("Kamu tidak bisa menonaktifkan akunmu sendiri.");
        }

        AppUser target = users.findById(targetId).orElseThrow(() -> ApiException.notFound("Pengguna tidak ditemukan."));
        boolean wasActive = target.isActiveUser();
        target.setIsActive(isActive ? 1 : 0);
        target.setUpdatedAt(Instant.now());
        audit.record(targetId, "isActive", wasActive, isActive, actor.getId());
        // Access token sudah ditolak di request berikutnya (status dibaca dari
        // database); refresh token dicabut supaya tidak menumpuk di Redis.
        if (!isActive) refreshTokens.revokeAll(targetId);
        // Berlaku seketika: bhap-api dan service ini membaca status aktif dari
        // database di setiap request, dan refresh token ditolak untuk akun nonaktif.
        log.info("event=user_status_changed userId={} isActive={} byUserId={}", targetId, isActive, actor.getId());
        return target;
    }

    /**
     * Mengubah peran akun. Berlaku pada request berikutnya, karena kedua
     * service membaca peran dari database, bukan dari token.
     */
    @Transactional
    public AppUser changeUserRole(AppUser actor, long targetId, String role) {
        // Alasan yang sama dengan menonaktifkan diri sendiri: ADMIN terakhir yang
        // menurunkan perannya hanya bisa dipulihkan lewat SQL.
        if (actor.getId() == targetId) {
            throw ApiException.businessRule("Kamu tidak bisa mengubah peran akunmu sendiri.");
        }

        AppUser target = users.findById(targetId).orElseThrow(() -> ApiException.notFound("Pengguna tidak ditemukan."));
        if (role.equals(target.getRole())) return target;
        requireBranchForOfficer(role, target.getBranchesId());
        return applyRoleChange(actor, target, role);
    }

    private AppUser applyRoleChange(AppUser actor, AppUser target, String role) {
        long targetId = target.getId();
        // Pemohon yang menjadi STAFF bisa memutus pengajuannya sendiri, dan
        // gry_cek_validasi aturan 8 mensyaratkan pemohon tetap NASABAH.
        if (Roles.NASABAH.equals(target.getRole())) {
            long applications = users.countApplicationsByUser(targetId);
            if (applications > 0) {
                throw ApiException.businessRule(
                    "Nasabah yang sudah punya pengajuan tidak bisa diubah perannya. Buat akun terpisah.");
            }
        }

        String from = target.getRole();
        target.setRole(role);
        target.setUpdatedAt(Instant.now());
        audit.record(targetId, "role", from, role, actor.getId());
        log.info("event=user_role_changed userId={} from={} to={} byUserId={}", targetId, from, role, actor.getId());
        return target;
    }

    /**
     * B7: ubah peran dan/atau cabang petugas. Akun nasabah tidak diubah di
     * sini; aturan peran sama dengan changeUserRole.
     */
    @Transactional
    public AppUser updateUser(AppUser actor, long targetId, UpdateUserRequest request) {
        AppUser target = users.findById(targetId).orElseThrow(() -> ApiException.notFound("Pengguna tidak ditemukan."));
        if (Roles.NASABAH.equals(target.getRole())) {
            throw ApiException.businessRule("Akun nasabah tidak diubah lewat menu petugas.");
        }
        // Sama dengan changeUserRole: diperiksa sebelum apa pun.
        if (request.getRole() != null && actor.getId() == targetId) {
            throw ApiException.businessRule("Kamu tidak bisa mengubah peran akunmu sendiri.");
        }
        // Peran dan cabang dinilai bersama: STAFF tanpa cabang yang dijadikan
        // APPROVER sambil diberi cabang di request yang sama tetap sah.
        String role = request.getRole() != null ? request.getRole() : target.getRole();
        Long branchesId = request.isBranchSet() ? request.getBranchesId() : target.getBranchesId();
        boolean roleChanges = request.getRole() != null && !request.getRole().equals(target.getRole());
        if (roleChanges || request.isBranchSet()) requireBranchForOfficer(role, branchesId);
        if (request.isBranchSet() && branchesId != null) requireActiveBranch(branchesId, "branchesId");

        if (roleChanges) applyRoleChange(actor, target, request.getRole());

        if (request.isBranchSet()) {
            audit.record(targetId, "branchesId", target.getBranchesId(), branchesId, actor.getId());
            target.setBranchesId(branchesId);
            target.setUpdatedAt(Instant.now());
            log.info("event=user_branch_changed userId={} branchesId={} byUserId={}", targetId, branchesId, actor.getId());
        }
        return target;
    }

    // ------------------------------------------------------------------ util

    /** Keputusan 35 §13 no. 2: hanya ADMIN yang boleh tanpa cabang. */
    private static void requireBranchForOfficer(String role, Long branchesId) {
        if (Roles.isBranchOfficer(role) && branchesId == null) {
            throw ApiException.validation("Cabang wajib dipilih untuk petugas.", "branchesId");
        }
    }

    private void requireActiveBranch(long branchesId, String field) {
        boolean ok = branches.find(branchesId).map(BranchDirectory.Branch::active).orElse(false);
        if (!ok) throw ApiException.validation("Cabang tidak ditemukan atau sudah tidak aktif.", field);
    }

    private String randomSecret() {
        byte[] bytes = new byte[32];
        secureRandom.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String blankToNull(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    private static boolean contains(String value, String upperNeedle) {
        return value != null && value.toUpperCase(Locale.ROOT).contains(upperNeedle);
    }

    private static boolean isUniqueViolation(DataIntegrityViolationException e) {
        Throwable cause = e;
        while (cause != null) {
            String message = cause.getMessage();
            if (message != null && message.contains("ORA-00001")) return true;
            cause = cause.getCause();
        }
        return false;
    }
}
