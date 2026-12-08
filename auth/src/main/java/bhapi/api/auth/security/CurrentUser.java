package bhapi.api.auth.security;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Parameter controller bertipe AppUser dengan anotasi ini diisi user yang
 * sedang login (dari header Authorization: Bearer). Endpoint yang memakainya
 * otomatis wajib login -- lihat CurrentUserResolver.
 *
 * roles diisi untuk membatasi peran. Pemeriksaannya terjadi saat parameter
 * ini di-resolve, yaitu SEBELUM @RequestBody divalidasi, sehingga urutannya
 * sama dengan bhap-api: 401 -> 403 -> 400. Taruh parameter ini paling awal.
 */
@Target(ElementType.PARAMETER)
@Retention(RetentionPolicy.RUNTIME)
public @interface CurrentUser {

    /** Peran yang boleh mengakses. Kosong = semua peran yang login. */
    String[] roles() default {};
}
