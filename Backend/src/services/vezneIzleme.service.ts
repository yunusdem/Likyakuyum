import {
  VezneIzlemeSqlRepository,
  VezneIzlemeSettings,
  VezneIzlemeDataResponse,
  VezneSonIslemItem,
} from "../models/vezneIzlemeSql.repository.js";

export class VezneIzlemeService {
  public static async getIzlemeData(dbContext?: {
    dbServer?: string;
    dbName?: string;
  }): Promise<VezneIzlemeDataResponse> {
    return await VezneIzlemeSqlRepository.getIzlemeData(dbContext);
  }

  public static async getSonIslemler(
    dbContext?: { dbServer?: string; dbName?: string },
    limit = 100,
    vezneId?: number,
    filters?: {
      paraId?: number;
      startDate?: string;
      endDate?: string;
      yon?: "GIRIS" | "CIKIS";
      search?: string;
    }
  ): Promise<VezneSonIslemItem[]> {
    return await VezneIzlemeSqlRepository.getSonIslemler(dbContext, limit, vezneId, filters);
  }

  public static async saveSettings(
    settings: VezneIzlemeSettings,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<VezneIzlemeSettings> {
    return await VezneIzlemeSqlRepository.saveSettings(settings, dbContext);
  }

  public static async updateBakiye(
    vezneId: number,
    paraId: number,
    miktar: number,
    dbContext?: { dbServer?: string; dbName?: string },
    kullaniciId?: number | null
  ): Promise<void> {
    return await VezneIzlemeSqlRepository.updateBakiye(vezneId, paraId, miktar, dbContext, kullaniciId);
  }

  public static async updateAllBakiyeler(
    items: { vezneId: number; paraId: number; miktar: number }[],
    dbContext?: { dbServer?: string; dbName?: string },
    kullaniciId?: number | null
  ): Promise<void> {
    return await VezneIzlemeSqlRepository.updateAllBakiyeler(items, dbContext, kullaniciId);
  }
}

