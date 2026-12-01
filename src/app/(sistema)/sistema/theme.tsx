"use client";
import { Moon } from "lucide-react";
import { useEffect } from "react";
export function FormEventTheme() {
  useEffect(() => {
    if (localStorage.getItem("sefting-tema") === "oscuro")
      document.querySelector(".erp")?.setAttribute("data-theme", "dark");
  }, []);
  return (
    <button
      type="button"
      className="erp-icon"
      aria-label="Cambiar tema"
      onClick={() => {
        const shell = document.querySelector(".erp");
        if (!shell) return;
        const dark = shell.getAttribute("data-theme") !== "dark";
        shell.setAttribute("data-theme", dark ? "dark" : "light");
        localStorage.setItem("sefting-tema", dark ? "oscuro" : "claro");
      }}
    >
      <Moon size={18} />
    </button>
  );
}
