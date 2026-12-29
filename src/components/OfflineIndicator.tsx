import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] inline-flex items-center gap-2 rounded-full bg-[#3a2013] border border-[#f59e0b] px-4 py-2 text-xs font-bold text-[#fde68a] shadow-xl whitespace-nowrap"
      role="status"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline — saved data दिख रहा है</span>
    </div>
  );
}
