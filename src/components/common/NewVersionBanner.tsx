import { useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { useNewVersionAvailable } from "../../lib/appVersion";

// Thanh mời tải lại khi production đã deploy bản mới (xem lib/appVersion.ts). Gắn ở main.tsx, ngoài App,
// để cả màn đăng nhập cũng thấy. "×" chỉ ẩn trong tab này — lần mở tab sau đã là bản mới.
export function NewVersionBanner() {
  const available = useNewVersionAvailable();
  const [hidden, setHidden] = useState(false);
  if (!available || hidden) return null;
  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[110] w-[calc(100%-2rem)] max-w-md" role="status">
      <div className="rounded-xl border border-sky-500/40 bg-sky-950/95 text-sky-100 px-4 py-3 text-xs font-semibold shadow-2xl backdrop-blur-md flex items-center gap-3">
        <RefreshCw className="w-4 h-4 shrink-0" />
        <span className="flex-1 leading-relaxed">Đã có bản mới của app.</span>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="shrink-0 rounded-lg bg-sky-100 text-sky-950 px-3 py-1.5 hover:bg-white transition-colors"
        >
          Tải lại
        </button>
        <button
          type="button"
          onClick={() => setHidden(true)}
          className="shrink-0 opacity-70 hover:opacity-100 transition-opacity"
          aria-label="Để sau"
          title="Để sau"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
