package bhapi.api.auth.security;

import java.util.Set;

import bhapi.api.auth.exception.ApiException;
import bhapi.api.auth.model.AppUser;

/** Peran akun -- sama dengan ROLES di bhap-api dan ck_gry_app_users_role di DDL. */
public final class Roles {

    public static final String ADMIN = "ADMIN";
    public static final String STAFF = "STAFF";
    public static final String NASABAH = "NASABAH";

    public static final Set<String> ALL = Set.of(ADMIN, STAFF, NASABAH);

    private Roles() {
    }

    /** Padanan authorize(...) di bhap-api: 403 kalau peran user tidak termasuk. */
    public static void require(AppUser user, String... allowed) {
        for (String role : allowed) {
            if (role.equals(user.getRole())) return;
        }
        throw ApiException.roleForbidden();
    }
}
