"use client";
import {useActionState} from "react";
import {archivarFirma} from "./archivo-firma-actions";
export function ArchivarFirma({firma,visita,tipo}:{firma:string;visita:string;tipo:"ingreso"|"salida"}){
 const [r,action,pending]=useActionState(archivarFirma,{mensaje:""});
 return <form action={action} className="erp-form">
 <input type="hidden" name="firma" value={firma}/><input type="hidden" name="visita" value={visita}/><input type="hidden" name="tipo" value={tipo}/>
 <label><input type="checkbox" name="confirmar" value="si" required/> Confirmo generar una copia histórica reconstruida, no el PDF original firmado.</label>
 <button className="btn btn-outline" disabled={pending}>{pending?"Archivando…":"Archivar copia histórica"}</button>
 {r.mensaje&&<p role="status">{r.mensaje}</p>}
 </form>;
}
