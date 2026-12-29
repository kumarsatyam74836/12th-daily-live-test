import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { getLiveClockParts } from '../constants/subjects';

export function LiveClockBox() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const india = getLiveClockParts(now, 'Asia/Kolkata');
  const america = getLiveClockParts(now, 'America/New_York');

  return (
    <div
      className="gradient-clock-box rounded-2xl px-3 py-2 text-[#2b1a12] shadow-md shadow-black/25 border border-[#f5d0c5] text-right shrink-0 select-none"
      aria-label="Live India and America clock"
    >
      <div className="flex items-center justify-end gap-1.5 leading-none">
        {india.isDaytime ? (
          <Sun className="w-3.5 h-3.5 text-[#d97706] shrink-0" strokeWidth={2.4} />
        ) : (
          <Moon className="w-3.5 h-3.5 text-[#6d28d9] shrink-0" strokeWidth={2.4} />
        )}
        <span className="text-[15px] sm:text-base font-extrabold tracking-tight tabular-nums">
          {india.timeWithSeconds}
        </span>
        <span className="text-[10px] font-bold text-[#9a3412]">{india.ampm}</span>
      </div>

      <div className="flex items-center justify-end gap-1 mt-1 text-[11px] font-semibold text-[#5a3620] leading-none">
        {america.isDaytime ? (
          <Sun className="w-3 h-3 text-[#d97706] shrink-0" strokeWidth={2.2} />
        ) : (
          <Moon className="w-3 h-3 text-[#6d28d9] shrink-0" strokeWidth={2.2} />
        )}
        <span className="tabular-nums">
          US {america.timeShort} {america.ampm}
        </span>
      </div>

      <div className="mt-1 text-[10px] sm:text-[11px] font-semibold text-[#7c2d12] leading-tight whitespace-nowrap">
        {india.hindiDate}
      </div>
    </div>
  );
}
