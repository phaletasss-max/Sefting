"use client";
import { useState } from "react";
import { Menu } from "lucide-react";
export function MobileNav({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="erp-nav" data-open={open}>
      <button
        type="button"
        className="erp-menu-toggle erp-icon"
        aria-controls="erp-modulos"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Menu size={18} /> Menú
      </button>
      <div
        id="erp-modulos"
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("a")) setOpen(false);
        }}
      >
        {children}
      </div>
    </div>
  );
}
