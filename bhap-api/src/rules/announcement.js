/**
 * Aturan tampil pengumuman. Dipakai API (bhap-api) dan harus sama dengan yang
 * diterapkan aplikasi saat membaca Firestore langsung:
 *   isActive == true (juga dijaga firebase/firestore.rules), dan
 *   expiresAt kosong atau masih di masa depan (disaring di aplikasi).
 */

/** @param {{ isActive: boolean, expiresAt: Date|null }} announcement */
function isAnnouncementVisible(announcement, now = new Date()) {
  if (!announcement?.isActive) return false;
  return !announcement.expiresAt || announcement.expiresAt.getTime() > now.getTime();
}

/** Disematkan dulu, lalu yang terbaru terbit. */
function compareAnnouncements(a, b) {
  if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
  const time = (item) => (item.publishedAt ?? item.createdAt)?.getTime() ?? 0;
  return time(b) - time(a);
}

export { isAnnouncementVisible, compareAnnouncements };
