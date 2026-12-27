import { NotFoundError, BusinessRuleError } from '../errors/index.js';
import { PROPERTY_STATUS, ADMIN_ONLY_PROPERTY_STATUSES, AUDIT_ENTITY } from '../constants.js';
import { simulate } from '../rules/annuity.js';
import { staticParameters } from './simulationParameterService.js';
import { auditChanges } from './shared/audit.js';
import { isEffective } from './shared/loadActiveRate.js';

const AUDITED_FIELDS = Object.freeze([
  'name',
  'price',
  'status',
  'developersId',
  'type',
  'city',
  'area',
  'province',
  'address',
  'bedrooms',
  'bathrooms',
  'landArea',
  'buildingArea',
  'clusterTower',
  'blockFloor',
  'electricityWatt',
  'hasPdamLine',
  'hasPhoneLine',
  'certificateType',
  'subsidyStatus',
  'facilities',
  'unitQuota',
  'latitude',
  'longitude',
]);

class PropertyService {
  /**
   * @param {{
   *   properties: import('../repositories/propertyRepository.js').default,
   *   propertyImages: import('../repositories/propertyImageRepository.js').default,
   *   developers: import('../repositories/developerRepository.js').default,
   *   rates?: import('../repositories/rateRepository.js').default,
   *   parameters?: { get(): Promise<object> },
   *   auditLogs?: import('../repositories/auditLogRepository.js').default,
   *   fileStorage: import('../integrations/storage/FileStorage.js').default,
   *   unitOfWork: import('../database/UnitOfWork.js').default
   * }} deps
   */
  constructor({ properties, propertyImages, developers, rates, parameters, auditLogs, fileStorage, unitOfWork }) {
    this.properties = properties;
    this.propertyImages = propertyImages;
    this.developers = developers;
    this.rates = rates;
    this.parameters = parameters ?? staticParameters();
    this.auditLogs = auditLogs;
    this.fileStorage = fileStorage;
    this.unitOfWork = unitOfWork;
  }

  /** F1. */
  async searchProperties({ page, actor, ...filter }) {
    // Selain ADMIN, filter status diabaikan (bukan ditolak) sehingga hasilnya
    // kembali ke default AVAILABLE.
    if (!actor?.isAdmin() && ADMIN_ONLY_PROPERTY_STATUSES.includes(filter.status)) {
      delete filter.status;
    }
    // Developer nonaktif: propertinya hilang dari katalog nasabah, ADMIN/STAFF tetap melihat.
    const activeDeveloperOnly = !actor?.isOfficer?.();
    const result = await this.properties.search({ ...filter, activeDeveloperOnly }, page);
    const preview = await this.#preview();
    return { ...result, items: result.items.map((item) => withInstallment(item, preview)) };
  }

  /** F10. */
  async listLocations() {
    return this.properties.locations();
  }

  /**
   * F2. Properti INACTIVE, atau milik developer nonaktif, disembunyikan dari
   * selain ADMIN/STAFF (404, sama seperti id yang tidak ada). SOLD tetap bisa
   * dibuka, mis. dari riwayat pengajuan.
   */
  async getPropertyDetail({ id, actor }) {
    const detail = await this.properties.findDetailById(id);
    const hidden = detail && (detail.status === PROPERTY_STATUS.INACTIVE || detail.developer.isActive === false);
    if (!detail || (hidden && !actor?.isOfficer?.())) {
      throw new NotFoundError('Properti tidak ditemukan.');
    }
    return this.#present(detail, { includeContact: Boolean(actor?.isOfficer?.()) });
  }

  /** F4. Mengembalikan bentuk F2 + developer.phone/email. */
  async createProperty({ actor, ...data }) {
    const developer = await this.developers.findById(data.developersId);
    if (!developer) {
      // Diperiksa lebih awal supaya pesannya menyebut developer, bukan
      // ORA-02291 yang diterjemahkan menjadi pesan umum.
      throw new NotFoundError('Developer tidak ditemukan.');
    }

    const id = await this.unitOfWork.run(async (tx) => {
      const newId = await this.properties.create(data, tx);
      const created = await this.properties.findForAudit(newId, tx);
      await this.#audit(newId, {}, created, AUDITED_FIELDS, actor, tx);
      return newId;
    });
    return this.#detailForAdmin(id);
  }

  /** F5. */
  async updateProperty({ id, actor, ...patch }) {
    const before = await this.properties.findForAudit(id);
    if (!before) throw new NotFoundError('Properti tidak ditemukan.');

    if (patch.developersId !== undefined && Number(patch.developersId) !== Number(before.developersId)) {
      const developer = await this.developers.findById(patch.developersId);
      if (!developer) throw new NotFoundError('Developer tidak ditemukan.');
    }
    if (patch.status !== undefined && patch.status !== before.status) {
      await this.#assertStatusChangeAllowed(id, patch.status);
    }

    await this.unitOfWork.run(async (tx) => {
      await this.properties.update(id, patch, tx);
      const after = await this.properties.findForAudit(id, tx);
      const fields = AUDITED_FIELDS.filter((field) => patch[field] !== undefined);
      await this.#audit(id, before, after, fields, actor, tx);
    });
    return this.#detailForAdmin(id);
  }

  /** F6. */
  async setPropertyStatus({ id, status, actor }) {
    const before = await this.properties.findById(id);
    if (!before) throw new NotFoundError('Properti tidak ditemukan.');

    if (status !== before.status) await this.#assertStatusChangeAllowed(id, status);

    await this.unitOfWork.run(async (tx) => {
      await this.properties.setStatus(id, status, tx);
      await this.#audit(id, before, { ...before, status }, ['status'], actor, tx);
    });
    return this.#detailForAdmin(id);
  }

  /**
   * Menghapus properti tanpa merusak riwayat. Tiga kemungkinan:
   *
   *   - masih ada pengajuan aktif      -> ditolak
   *   - pernah diajukan / disimulasikan -> tidak dihapus, dijadikan INACTIVE
   *   - belum pernah dipakai           -> baris dan fotonya benar-benar dihapus
   */
  async deleteProperty({ id, actor }) {
    const property = await this.properties.findById(id);
    if (!property) throw new NotFoundError('Properti tidak ditemukan.');

    const images = await this.propertyImages.listByProperty(id);

    const result = await this.unitOfWork.run(async (tx) => {
      const usage = await this.properties.findUsage(id, tx);

      if (usage.activeApplications > 0) {
        throw new BusinessRuleError(
          'Properti masih terkait pengajuan KPR aktif, jadi tidak bisa dihapus.',
          { activeApplications: usage.activeApplications }
        );
      }

      if (usage.applications > 0 || usage.simulations > 0) {
        await this.properties.setStatus(id, PROPERTY_STATUS.INACTIVE, tx);
        await this.#audit(id, property, { ...property, status: PROPERTY_STATUS.INACTIVE }, ['status'], actor, tx);
        return { propertiesId: id, deleted: false, status: PROPERTY_STATUS.INACTIVE };
      }

      await this.propertyImages.removeByProperty(id, tx);
      await this.properties.remove(id, tx);
      return { propertiesId: id, deleted: true, status: null };
    });

    if (result.deleted) {
      // Sesudah commit. Berkas yang gagal dihapus hanya menjadi sampah di disk;
      // datanya sudah benar, jadi request tidak digagalkan.
      await Promise.allSettled(images.map((image) => this.fileStorage.remove(image.url)));
    }

    return result;
  }

  /**
   * INACTIVE sama efeknya dengan menghapus properti dari showcase. SOLD saat
   * pengajuan lain masih berjalan membuat pemohonnya menunggu rumah yang sudah
   * terjual; tolak atau putuskan dulu pengajuan itu. Untuk SOLD, pengajuan
   * yang sudah disetujui (APPROVED, AKAD_SCHEDULED) tidak dihitung, jadi alur
   * "setujui lalu tandai terjual" tetap jalan. INACTIVE menghitung semua yang
   * masih berjalan, termasuk yang menunggu akad.
   */
  async #assertStatusChangeAllowed(id, status) {
    if (status === PROPERTY_STATUS.INACTIVE) await this.#assertNoActiveApplication(id, 'dinonaktifkan');
    if (status === PROPERTY_STATUS.SOLD) {
      await this.#assertNoActiveApplication(id, 'ditandai terjual', { undecidedOnly: true });
    }
  }

  async #assertNoActiveApplication(id, verb, { undecidedOnly = false } = {}) {
    const usage = await this.properties.findUsage(id);
    const activeApplications = undecidedOnly
      ? usage.undecidedApplications ?? usage.activeApplications
      : usage.activeApplications;
    if (activeApplications > 0) {
      throw new BusinessRuleError(
        `Properti masih terkait pengajuan KPR aktif, jadi tidak bisa ${verb}.`,
        { activeApplications }
      );
    }
  }

  async #detailForAdmin(id) {
    const detail = await this.properties.findDetailById(id);
    return this.#present(detail, { includeContact: true });
  }

  async #present(detail, { includeContact }) {
    const [images, preview] = await Promise.all([
      this.propertyImages.listByProperty(detail.propertiesId),
      this.#preview(),
    ]);
    const developer = includeContact
      ? detail.developer
      : {
          developersId: detail.developer.developersId,
          name: detail.developer.name,
          description: detail.developer.description,
          logoKey: detail.developer.logoKey,
          propertyCount: detail.developer.propertyCount,
        };
    return { ...withInstallment(detail, preview), developer, images };
  }

  /**
   * Asumsi pratinjau G4 (DP, tenor, produk bunga). Produk yang tidak ada atau
   * sudah nonaktif membuat monthlyInstallmentFrom null, bukan error.
   */
  async #preview() {
    const params = await this.parameters.get();
    if (!this.rates || !params.previewRatesId) return null;
    const rate = await this.rates.findById(params.previewRatesId);
    if (!rate || !rate.isActive || !isEffective(rate)) return null;
    return {
      dpPercentage: Number(params.previewDpPercent),
      tenorMonths: Number(params.previewTenorMonths),
      annualRatePercent: Number(rate.interestRate),
    };
  }

  async #audit(id, before, after, fields, actor, tx) {
    await auditChanges(this.auditLogs, {
      entityType: AUDIT_ENTITY.PROPERTY,
      entityId: Number(id),
      before,
      after,
      fields,
      actor,
      tx,
    });
  }
}

function withInstallment(property, preview) {
  let monthlyInstallmentFrom = null;
  if (preview && Number(property.price) > 0) {
    monthlyInstallmentFrom = simulate({ propertyPrice: Number(property.price), ...preview }).monthlyInstallment;
  }
  return { ...property, monthlyInstallmentFrom };
}

export default PropertyService;
