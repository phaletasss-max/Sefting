"use client";
import { useActionState } from "react";
import { archivarFiscal } from "./archivo-fiscal-actions";
import type { FormatoFiscal, TipoFiscal } from "@/lib/sistema/cpe/archivo-fiscal";

function Archivo({venta,tipo,formato,admin}:{venta:string;tipo:TipoFiscal;formato:FormatoFiscal;admin:boolean}) {
  const [estado,accion,pending] = useActionState(archivarFiscal,{error:"",ok:""});
  return <div className="flex flex-wrap gap-2 items-center">
    <a className="btn btn-outline" href={`/sistema/ventas/${venta}/archivo-fiscal/${tipo}/${formato}`}>Descargar {formato.toUpperCase()} guardado</a>
    {admin && <form action={accion}>
      <input type="hidden" name="venta" value={venta}/>
      <input type="hidden" name="tipo" value={tipo}/>
      <input type="hidden" name="formato" value={formato}/>
      <button className="btn btn-outline" disabled={pending}>{pending?"Archivando…":"Archivar "+formato.toUpperCase()}</button>
      {estado.error && <p role="alert">{estado.error}</p>}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </form>}
  </div>;
}
export function ArchivosFiscales({venta,tipo,admin}:{venta:string;tipo:TipoFiscal;admin:boolean}) {
  return <div className="space-y-2">
    <p className="erp-muted text-sm">Copias privadas del proveedor. Si aún no se archivó un archivo, administración puede recuperarlo.</p>
    {(["xml","cdr","pdf"] as const).map(formato=><Archivo key={formato} venta={venta} tipo={tipo} formato={formato} admin={admin}/>)}
  </div>;
}
