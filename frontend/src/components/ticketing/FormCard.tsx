import type { ReactNode } from 'react';

/** Kaart op de publieke inschrijfpagina. */
export function FormCard({ children }: { children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-3xl border border-line/90 bg-card shadow-[0_18px_45px_-22px_rgba(8,28,60,0.16)]">
      <div className="h-1 w-full bg-gradient-to-r from-[#041c3a] via-[#041c3a] to-[#ec6525]" />
      <div className="p-6 sm:p-8">{children}</div>
    </div>
  );
}
