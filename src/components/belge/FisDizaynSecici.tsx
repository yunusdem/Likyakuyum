import React from "react";
import { IconLayoutList } from "@tabler/icons-react";

/**
 * Önizleme / yazdırma penceresinde fiş dizaynı (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md FD3): 4 düğme (Dizayn 0–3).
 * `basilan`: sunucunun çizdiği dizayn (kullanıcı kartı / istatistik / pencere seçimine göre). Seçim o baskı için geçer ve bu
 * bilgisayarda "son seçilen" olarak hatırlanır.
 */
export const FisDizaynSecici: React.FC<{ basilan: number | null | undefined; onSec: (dizayn: number) => void; disabled?: boolean }> = ({ basilan, onSec, disabled }) => (
  <div className="d-flex align-items-center gap-1" role="group" aria-label="Fiş dizaynı">
    <span className="text-secondary small fw-bold d-flex align-items-center gap-1">
      <IconLayoutList size={14} />
      Dizayn:
    </span>
    <div className="btn-group btn-group-sm">
      {[0, 1, 2, 3].map((d) => (
        <button
          key={d}
          type="button"
          disabled={disabled}
          aria-pressed={basilan === d}
          title={`Dizayn ${d}`}
          className={`btn ${basilan === d ? "btn-primary" : "btn-outline-secondary"} px-2 fw-bold`}
          style={{ minWidth: 30 }}
          onClick={() => onSec(d)}
        >
          {d}
        </button>
      ))}
    </div>
  </div>
);

export default FisDizaynSecici;
