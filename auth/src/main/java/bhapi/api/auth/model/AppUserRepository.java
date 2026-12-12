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

    Optional<AppUser> findByEmailHash(String emailHash);

    /**
     * Cari user berdasarkan email. Kolom email terenkripsi, jadi yang
     * dicocokkan adalah blind index-nya (email_hash, UNIQUE).
     */
    default Optional<AppUser> findByEmail(String email) {
        return findByEmailHash(AppUser.emailIndex(email));
    }

    /**
     * Daftar user untuk ADMIN tanpa kata kunci. Parameter null = tidak difilter.
     * Pencarian nama/email (kolom terenkripsi) dilakukan di UserService.
     */
    @Query("""
        SELECT u FROM AppUser u
         WHERE (:role IS NULL OR u.role = :role)
           AND (:isActive IS NULL OR u.isActive = :isActive)
        """)
    Page<AppUser> search(@Param("role") String role, @Param("isActive") Integer isActive, Pageable pageable);

    /** Sama dengan {@link #search} tanpa paging, untuk pencarian kata kunci di aplikasi. */
    @Query("""
        SELECT u FROM AppUser u
         WHERE (:role IS NULL OR u.role = :role)
           AND (:isActive IS NULL OR u.isActive = :isActive)
         ORDER BY u.createdAt DESC, u.id DESC
        """)
    java.util.List<AppUser> searchAll(@Param("role") String role, @Param("isActive") Integer isActive);

    /**
     * Satu-satunya bacaan service ini ke tabel milik bhap-api, dan hanya
     * membaca: aturan "nasabah yang sudah punya pengajuan tidak bisa diubah
     * perannya" butuh jumlah pengajuannya. Lihat UserService.changeUserRole.
     */
    @Query(value = "SELECT COUNT(*) FROM gry_applications WHERE app_users_id = :userId", nativeQuery = true)
    long countApplicationsByUser(@Param("userId") Long userId);
}
