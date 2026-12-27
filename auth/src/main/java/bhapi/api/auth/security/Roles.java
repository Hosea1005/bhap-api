package bhapi.api.auth.security;

import java.util.Set;

import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;

/** Peran akun -- sama dengan ROLES di bhap-api dan ck_gry_app_users_role di DDL. */
public final class Roles {

    public static final String ADMIN = "ADMIN";
    /** Analis Kredit: verifikasi dokumen dan rekomendasi ke pemutus. */
    public static final String STAFF = "STAFF";
    /** Pemutus Kredit: keputusan akhir atas rekomendasi analis. */
    public static final String APPROVER = "APPROVER";
    /** Administrasi Kredit: jadwal akad dan SPK. */
    public static final String CREDIT_ADMIN = "CREDIT_ADMIN";
    public static final String NASABAH = "NASABAH";

    public static final Set<String> ALL = Set.of(ADMIN, STAFF, APPROVER, CREDIT_ADMIN, NASABAH);

    /** Petugas cabang: wajib punya cabang tugas dan hanya melihat pengajuan cabangnya. */
    public static final Set<String> BRANCH_OFFICERS = Set.of(STAFF, APPROVER, CREDIT_ADMIN);

    private Roles() {
    }

    public static boolean isBranchOfficer(String role) {
        return role != null && BRANCH_OFFICERS.contains(role);
    }

    /** Padanan authorize(...) di bhap-api: 403 kalau peran user tidak termasuk. */
    public static void require(AppUser user, String... allowed) {
        for (String role : allowed) {
            if (role.equals(user.getRole())) return;
        }
        throw ApiException.roleForbidden();
    }
}
