package bhapi.api.auth.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonSetter;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;

/**
 * B7: ubah peran dan/atau cabang petugas. branchesId null = cabang dilepas;
 * tidak dikirim = tidak diubah.
 */
public class UpdateUserRequest {

    @Pattern(regexp = "STAFF|APPROVER|CREDIT_ADMIN|ADMIN", message = "Peran harus STAFF, APPROVER, CREDIT_ADMIN, atau ADMIN.")
    private String role;

    @Positive(message = "Cabang tidak valid.")
    private Long branchesId;

    private boolean branchSet;

    public String getRole() { return role; }
    public void setRole(String role) { this.role = role; }

    public Long getBranchesId() { return branchesId; }

    @JsonSetter("branchesId")
    public void setBranchesId(Long branchesId) {
        this.branchesId = branchesId;
        this.branchSet = true;
    }

    @JsonIgnore
    public boolean isBranchSet() { return branchSet; }

    @JsonIgnore
    @AssertTrue(message = "Tidak ada isian yang diubah.")
    public boolean isAnyFieldPresent() {
        return role != null || branchSet;
    }
}
