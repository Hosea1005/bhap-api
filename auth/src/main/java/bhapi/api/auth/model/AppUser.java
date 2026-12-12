package bhapi.api.auth.model;

import jakarta.persistence.*;
import bhapi.api.auth.security.EncryptedStringConverter;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;

/**
 * Mapping ke tabel gry_app_users yang sudah ada (lihat sql/01-ddl.sql di
 * project bhap-api). Kolom-kolom identitas KTP/NPWP yang ditambahkan lewat
 * sql/08-identitas-user.sql SENGAJA tidak dipetakan di sini -- itu tetap
 * urusan Business service (hasil ekstraksi dokumen), bukan Auth service.
 */
@Entity
@Table(name = "gry_app_users")
@Getter
@Setter
public class AppUser {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "app_users_id")
    private Long id;

    /** Disimpan terenkripsi (sql/04-pii-name-email.sql); entity memegang nama aslinya. */
    @Column(nullable = false)
    @Convert(converter = EncryptedStringConverter.class)
    private String name;

    /**
     * Disimpan terenkripsi. Karena ciphertext selalu berbeda, pencarian dan
     * UNIQUE memakai {@link #emailHash}, yang diisi otomatis dari email ini.
     */
    @Column(nullable = false)
    @Convert(converter = EncryptedStringConverter.class)
    private String email;

    /** Blind index email (HMAC-SHA256, UNIQUE). Jangan diisi manual. */
    @Column(name = "email_hash", nullable = false)
    @Setter(AccessLevel.NONE)
    private String emailHash;

    @Column(name = "password_hash", nullable = false)
    private String passwordHash;

    /** ADMIN | STAFF | NASABAH -- lihat ck_gry_app_users_role di DDL. */
    @Column(nullable = false)
    private String role;

    /** Disimpan terenkripsi (sql/03-pii-phone.sql); entity memegang nomor aslinya. */
    @Convert(converter = EncryptedStringConverter.class)
    private String phone;

    /** Oracle NUMBER(1): 1 = aktif, 0 = nonaktif. Bukan boolean asli. */
    @Column(name = "is_active", nullable = false)
    private Integer isActive;

    @Column(name = "created_at", insertable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at")
    private Instant updatedAt;

    // ---- Kolom API Handoff (auth/sql/01-users-handoff.sql)

    /** C1: kapan nasabah setuju berbagi data wondr -> BHAP. null = belum/dicabut. */
    @Column(name = "data_consent_at")
    private Instant dataConsentAt;

    /** B2: cabang pilihan nasabah. */
    @Column(name = "preferred_branches_id")
    private Long preferredBranchesId;

    /** B6/B7: cabang tugas petugas. */
    @Column(name = "branches_id")
    private Long branchesId;

    /** B4: login berhasil terakhir. */
    @Column(name = "last_login_at")
    private Instant lastLoginAt;

    /** B6: PENDING untuk akun undangan, ACCEPTED sesudah kata sandi ditetapkan. */
    @Column(name = "invitation_status")
    private String invitationStatus;

    /**
     * Satu-satunya cara menormalkan email -- sama dengan User.normalizeEmail()
     * di bhap-api: trim + huruf kecil. Dipakai saat menyimpan DAN mencari,
     * supaya "Andi@Mail.com" dan "andi@mail.com" adalah akun yang sama, dan
     * bhap-api (yang selalu mencari dalam huruf kecil) menemukan user yang
     * didaftarkan lewat service ini.
     */
    public static String normalizeEmail(String email) {
        return email == null ? null : email.trim().toLowerCase(java.util.Locale.ROOT);
    }

    /** Blind index untuk email apa pun -- dipakai saat menyimpan DAN mencari. */
    public static String emailIndex(String email) {
        return EncryptedStringConverter.crypto().blindIndex(normalizeEmail(email));
    }

    @PrePersist
    @PreUpdate
    void refreshEmailHash() {
        this.emailHash = emailIndex(email);
    }

    public boolean isActiveUser() {
        return isActive != null && isActive == 1;
    }
}
