package bhapi.api.auth.service;

import java.time.Instant;
import java.util.Locale;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import bhapi.api.auth.dto.CreateUserRequest;
import bhapi.api.auth.dto.UpdateProfileRequest;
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

    private final AppUserRepository users;
    private final PasswordEncoder passwordEncoder;
    private final EntityManager entityManager;

    public UserService(AppUserRepository users, PasswordEncoder passwordEncoder, EntityManager entityManager) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.entityManager = entityManager;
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
        user.setPasswordHash(passwordEncoder.encode(rawPassword));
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

    /** Akun yang dibuat ADMIN, termasuk STAFF dan ADMIN lain. */
    @Transactional
    public AppUser createUser(AppUser actor, CreateUserRequest request) {
        AppUser user = createAccount(request.name(), request.email(), request.password(),
            request.phone(), request.role());
        log.info("event=user_created userId={} role={} byUserId={}", user.getId(), user.getRole(), actor.getId());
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
        if (request.name() != null && !request.name().isEmpty()) user.setName(request.name());
        if (request.phone() != null && !request.phone().isEmpty()) user.setPhone(request.phone());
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
            throw ApiException.validation("Password lama tidak cocok.");
        }
        user.setPasswordHash(passwordEncoder.encode(newPassword));
        user.setUpdatedAt(Instant.now());
        log.info("event=password_changed userId={}", user.getId());
    }

    // ------------------------------------------------------------------ administrasi (ADMIN)

    @Transactional(readOnly = true)
    public Page<AppUser> listUsers(String role, Boolean isActive, String q, int page, int pageSize) {
        String pattern = (q == null || q.isBlank()) ? null : "%" + q.trim().toUpperCase(Locale.ROOT) + "%";
        Integer active = isActive == null ? null : (isActive ? 1 : 0);
        PageRequest pageable = PageRequest.of(page - 1, pageSize,
            Sort.by(Sort.Order.desc("createdAt"), Sort.Order.desc("id")));
        return users.search(role, active, pattern, pageable);
    }

    @Transactional
    public AppUser setUserStatus(AppUser actor, long targetId, boolean isActive) {
        // ADMIN tidak boleh menonaktifkan dirinya sendiri. Kalau hanya ada satu
        // ADMIN, sistem jadi tidak punya administrator dan hanya bisa diperbaiki
        // lewat SQL langsung ke database.
        if (actor.getId() == targetId && !isActive) {
            throw ApiException.businessRule("Anda tidak bisa menonaktifkan akun Anda sendiri.");
        }

        AppUser target = users.findById(targetId).orElseThrow(() -> ApiException.notFound("Pengguna tidak ditemukan."));
        target.setIsActive(isActive ? 1 : 0);
        target.setUpdatedAt(Instant.now());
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
            throw ApiException.businessRule("Anda tidak bisa mengubah peran akun Anda sendiri.");
        }

        AppUser target = users.findById(targetId).orElseThrow(() -> ApiException.notFound("Pengguna tidak ditemukan."));
        if (role.equals(target.getRole())) return target;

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
        log.info("event=user_role_changed userId={} from={} to={} byUserId={}", targetId, from, role, actor.getId());
        return target;
    }

    // ------------------------------------------------------------------ util

    private static String blankToNull(String value) {
        if (value == null) return null;
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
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
