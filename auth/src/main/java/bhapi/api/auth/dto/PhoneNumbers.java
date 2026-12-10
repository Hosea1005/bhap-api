package bhapi.api.auth.dto;

/** Handoff §6: HP 8-15 digit. Spasi, tanda hubung, dan awalan + dibuang dulu. */
public final class PhoneNumbers {

    private PhoneNumbers() {
    }

    public static String normalize(String phone) {
        if (phone == null) return null;
        String digits = phone.trim().replaceAll("[\\s-]", "");
        if (digits.startsWith("+")) digits = digits.substring(1);
        return digits.isEmpty() ? null : digits;
    }
}
