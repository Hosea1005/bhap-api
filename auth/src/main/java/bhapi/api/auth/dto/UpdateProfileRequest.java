package bhapi.api.auth.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonSetter;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

/**
 * B2: name, phone, preferredBranchesId. Email adalah kunci login dan peran
 * adalah batas keamanan, jadi keduanya tidak bisa diubah di sini.
 *
 * Kelas biasa (bukan record) karena preferredBranchesId membedakan "tidak
 * dikirim" (tidak diubah) dari null (pilihan cabang dihapus).
 */
public class UpdateProfileRequest {

    @Size(min = 3, max = 150, message = "Nama harus 3-150 karakter.")
    private String name;

    @Pattern(regexp = "\\d{8,15}", message = "Nomor HP harus 8-15 digit.")
    private String phone;

    @Positive(message = "Cabang tidak valid.")
    private Long preferredBranchesId;

    private boolean preferredBranchSet;

    public String getName() { return name; }
    public void setName(String name) { this.name = name == null ? null : name.trim(); }

    public String getPhone() { return phone; }
    public void setPhone(String phone) { this.phone = PhoneNumbers.normalize(phone); }

    public Long getPreferredBranchesId() { return preferredBranchesId; }

    @JsonSetter("preferredBranchesId")
    public void setPreferredBranchesId(Long preferredBranchesId) {
        this.preferredBranchesId = preferredBranchesId;
        this.preferredBranchSet = true;
    }

    @JsonIgnore
    public boolean isPreferredBranchSet() { return preferredBranchSet; }

    /** PATCH kosong hampir selalu bug di klien; membalas 200 akan menyembunyikannya. */
    @JsonIgnore
    @AssertTrue(message = "Tidak ada isian yang diubah.")
    public boolean isAnyFieldPresent() {
        return name != null || phone != null || preferredBranchSet;
    }
}
