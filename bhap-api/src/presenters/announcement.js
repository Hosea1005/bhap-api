const iso = (date) => (date ? date.toISOString() : null);

/**
 * Publik (nasabah, tanpa login) hanya menerima isi pengumuman; ADMIN juga
 * melihat status aktif dan waktu perubahan.
 */
function presentAnnouncement(announcement, { admin = false } = {}) {
  const view = {
    announcementId: announcement.announcementId,
    title: announcement.title,
    body: announcement.body,
    category: announcement.category,
    isPinned: announcement.isPinned,
    publishedAt: iso(announcement.publishedAt),
    expiresAt: iso(announcement.expiresAt),
  };
  if (!admin) return view;
  return {
    ...view,
    isActive: announcement.isActive,
    createdAt: iso(announcement.createdAt),
    updatedAt: iso(announcement.updatedAt),
    ...(announcement.pushQueued !== undefined && { pushQueued: announcement.pushQueued }),
  };
}

export { presentAnnouncement };
