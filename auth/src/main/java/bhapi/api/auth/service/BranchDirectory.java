package bhapi.api.auth.service;

import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Bacaan ke gry_branches (milik bhap-api, hanya dibaca di sini): nama cabang
 * untuk response user dan cek cabang aktif saat B2/B6/B7.
 *
 * Nama cabang jarang berubah, jadi disimpan sebentar di memori supaya daftar
 * user (B4) tidak memicu satu query per baris.
 */
@Service
public class BranchDirectory {

    private static final long CACHE_MILLIS = 60_000;

    public record Branch(long branchesId, String name, boolean active) {}

    private record Cached(Branch branch, long at) {}

    private final JdbcTemplate jdbc;
    private final Map<Long, Cached> cache = new ConcurrentHashMap<>();

    public BranchDirectory(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<Branch> find(Long branchesId) {
        if (branchesId == null) return Optional.empty();
        Cached hit = cache.get(branchesId);
        if (hit != null && System.currentTimeMillis() - hit.at() < CACHE_MILLIS) {
            return Optional.of(hit.branch());
        }
        var rows = jdbc.query(
            "SELECT branches_id, name, is_active FROM gry_branches WHERE branches_id = ?",
            (rs, i) -> new Branch(rs.getLong("branches_id"), rs.getString("name"), rs.getInt("is_active") == 1),
            branchesId);
        if (rows.isEmpty()) return Optional.empty();
        cache.put(branchesId, new Cached(rows.get(0), System.currentTimeMillis()));
        return Optional.of(rows.get(0));
    }

    /** {branchesId, name} untuk response, atau null. */
    public Map<String, Object> summary(Long branchesId) {
        return find(branchesId)
            .<Map<String, Object>>map(b -> Map.of("branchesId", b.branchesId(), "name", b.name()))
            .orElse(null);
    }
}
