import { Download, Share2, WifiOff, X } from 'lucide-react';
import { useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-[#B86A14] px-3 py-1.5 text-xs font-medium text-white"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>اتصال قطع است؛ برای حفاظت از اطلاعات تیم، نمایش و ثبت داده تا اتصال دوباره متوقف است.</span>
    </div>
  );
}

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F6E64] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0c5951] transition-colors"
      >
        <Download className="h-3.5 w-3.5" />
        <span>نصب اپلیکیشن</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <div className="relative">
        <button
          type="button"
          onClick={() => setShowIOSGuide((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E5E0] bg-white px-3 py-1.5 text-xs font-medium text-[#141816] hover:bg-[#F6F7F5]"
        >
          <Share2 className="h-3.5 w-3.5 text-[#0F6E64]" />
          <span>نصب روی آیفون</span>
        </button>
        {showIOSGuide && (
          <div className="absolute left-0 top-10 z-50 w-64 rounded-xl border border-[#E2E5E0] bg-white p-3 text-xs text-[#141816] shadow-lg">
            <div className="mb-1.5 flex items-center justify-between font-semibold">
              <span>راهنمای نصب در iOS</span>
              <button type="button" onClick={() => setShowIOSGuide(false)} aria-label="بستن">
                <X className="h-3.5 w-3.5 text-[#5A635E]" />
              </button>
            </div>
            <p className="leading-5 text-[#5A635E]">
              در مرورگر Safari دکمه اشتراک‌گذاری را بزنید و گزینه{' '}
              <strong className="text-[#141816]">Add to Home Screen</strong> را انتخاب کنید.
            </p>
          </div>
        )}
      </div>
    );
  }

  return null;
}
