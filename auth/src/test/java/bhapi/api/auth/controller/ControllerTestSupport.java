package bhapi.api.auth.controller;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.Optional;

import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import bhapi.api.auth.exception.GlobalExceptionHandler;
import bhapi.api.auth.model.AppUser;
import bhapi.api.auth.model.AppUserRepository;
import bhapi.api.auth.security.CurrentUserResolver;
import bhapi.api.auth.service.JwtService;

/** MockMvc tanpa Spring Boot: resolver @CurrentUser asli + handler error global. */
abstract class ControllerTestSupport {

    protected final JwtService jwt = mock(JwtService.class);
    protected final AppUserRepository users = mock(AppUserRepository.class);

    protected MockMvc mvc(Object controller) {
        return MockMvcBuilders.standaloneSetup(controller)
            .setCustomArgumentResolvers(new CurrentUserResolver(jwt, users))
            .setControllerAdvice(new GlobalExceptionHandler())
            .build();
    }

    /** Token "tok-{id}" dianggap sah untuk pengguna ini. */
    protected AppUser signedIn(long id, String role) {
        AppUser user = new AppUser();
        user.setId(id);
        user.setRole(role);
        user.setName("Pengguna " + id);
        user.setEmail("user" + id + "@example.com");
        user.setIsActive(1);
        when(jwt.verifyAccessToken("tok-" + id)).thenReturn(id);
        when(users.findById(id)).thenReturn(Optional.of(user));
        return user;
    }

    protected static String bearer(long id) {
        return "Bearer tok-" + id;
    }
}
