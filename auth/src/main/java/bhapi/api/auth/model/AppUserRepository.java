package bhapi.api.auth.model;

import java.util.Optional;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/**
 * Service auth adalah SATU-SATUNYA penulis gry_app_users. bhap-api hanya
 * membacanya (verifikasi token, nama pemohon).
 */
public interface AppUserRepository extends JpaRepository<AppUser, Long> {

    /** email harus sudah dinormalkan (AppUser.normalizeEmail). */
    Optional<AppUser> findByEmail(String email);

    /**
     * Daftar user untuk ADMIN. Parameter null = tidak difilter. q sudah
     * berbentuk pola LIKE huruf besar ("%ANDI%"): nama dicocokkan tanpa
     * peduli huruf besar-kecil, email selalu tersimpan huruf kecil.
     */
    @Query("""
        SELECT u FROM AppUser u
         WHERE (:role IS NULL OR u.role = :role)
           AND (:isActive IS NULL OR u.isActive = :isActive)
           AND (:q IS NULL OR UPPER(u.name) LIKE :q OR u.email LIKE LOWER(:q))
        """)
    Page<AppUser> search(@Param("role") String role, @Param("isActive") Integer isActive,
                         @Param("q") String q, Pageable pageable);

    /**
     * Satu-satunya bacaan service ini ke tabel milik bhap-api, dan hanya
     * membaca: aturan "nasabah yang sudah punya pengajuan tidak bisa diubah
     * perannya" butuh jumlah pengajuannya. Lihat UserService.changeUserRole.
     */
    @Query(value = "SELECT COUNT(*) FROM gry_applications WHERE app_users_id = :userId", nativeQuery = true)
    long countApplicationsByUser(@Param("userId") Long userId);
}
