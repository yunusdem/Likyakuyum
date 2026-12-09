/** Devir / Yenile / Geri Al bitince üst devir bandı hemen yeniden sorulur (bağımsız dosya: admin paneli kullanıcı oturum koduna bağlanmasın) */
export const DEVIR_BANDI_YENILE_OLAYI = "likya-devir-bandi-yenile";

export const devirBandiniYenile = (): void => {
  window.dispatchEvent(new Event(DEVIR_BANDI_YENILE_OLAYI));
};
