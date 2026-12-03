import {
  DovizFisSqlRepository,
  DovizFisModel,
  SaveDovizFisDto,
} from "../models/dovizFisSql.repository.js";
import { ApiError } from "../utils/ApiError.js";
import type { FisDurbunFiltre } from "../utils/fisDurbunFiltre.js";
import { DovizFisIptalService, type EbelgeIptalOzeti, type FisIptalKilidi } from "./dovizFisIptal.service.js";

export class DovizFisService {
  public static async getFisList(
    filter?: { search?: string; tip?: number; vezneId?: number; limit?: number; baslangic?: string | null; isArbitraj?: boolean; onlyOwnRecords?: boolean; userId?: number; userVezneId?: number; durbun?: FisDurbunFiltre },
    dbContext?: { dbServer?: string; dbName?: string }
  ) {
    return DovizFisSqlRepository.findAll(filter, dbContext);
  }

  public static async getFisById(
    id: number,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<DovizFisModel & { ebelgeIptalKilidi: FisIptalKilidi }> {
    if (!id || isNaN(id)) {
      throw ApiError.badRequest("Geçerli bir Fiş ID belirtilmelidir.");
    }
    const item = await DovizFisSqlRepository.findById(id, dbContext);
    if (!item) {
      throw ApiError.notFound("İstenen Döviz Fişi kaydı bulunamadı.");
    }
    // e-Döviz iptal bildirimi süren / yarım kalan fiş ekranda kilitlenir (docs/EBELGE_IPTAL_YOL_HARITASI.md K3, Y3).
    // Okunamazsa fiş yine açılır, kilit sunucuda kayıtta ayrıca denetlenir.
    const ebelgeIptalKilidi = await DovizFisIptalService.kilit(id, dbContext, item.iptal).catch(() => null);
    return { ...item, ebelgeIptalKilidi };
  }

  public static async saveFis(
    dto: SaveDovizFisDto,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<DovizFisModel> {
    if ((!dto.satirlar || dto.satirlar.length === 0) && (!dto.arbitrajSatirlar || dto.arbitrajSatirlar.length === 0)) {
      throw ApiError.badRequest("Fiş kaydı için en az bir döviz kalemi girilmelidir.");
    }
    // Y3: iptal edilmiş ya da e-Döviz iptali süren fiş değiştirilemez (ekrandaki kilidin sunucu karşılığı)
    await DovizFisIptalService.kayitEngeli(dto.fisId, dbContext);
    return DovizFisSqlRepository.saveViaProcedure(dto, dbContext);
  }

  /**
   * Fişi iptal eder; gönderilmiş e-Döviz belgesi varsa önce ICE'ye iptal bildirimi gider (docs/EBELGE_IPTAL_YOL_HARITASI.md K3).
   * `ebelgeIptal.durum` IPTAL_EDILIYOR ise fiş henüz iptal edilmedi: ICE sonucu gelince kendiliğinden iptal edilir.
   */
  public static async iptalEt(
    id: number,
    dbContext?: { dbServer?: string; dbName?: string },
    kullaniciId?: number
  ): Promise<(DovizFisModel & { ebelgeIptal: EbelgeIptalOzeti }) | null> {
    if (!id || isNaN(id)) {
      throw ApiError.badRequest("İptal edilecek Fiş ID belirtilmelidir.");
    }
    return DovizFisIptalService.iptalEt(id, dbContext, kullaniciId || 1);
  }

  /** Döviz fişleri silinmez, iptal edilir (iptalEt ile aynı yol) */
  public static async deleteFis(
    id: number,
    dbContext?: { dbServer?: string; dbName?: string },
    kullaniciId?: number
  ): Promise<boolean> {
    if (!id || isNaN(id)) {
      throw ApiError.badRequest("İptal edilecek Fiş ID belirtilmelidir.");
    }
    await DovizFisIptalService.iptalEt(id, dbContext, kullaniciId || 1);
    return true;
  }

  public static async getVezneBakiye(
    vezneId: number,
    dbContext?: { dbServer?: string; dbName?: string }
  ) {
    return DovizFisSqlRepository.getVezneBakiye(vezneId, dbContext);
  }
}
