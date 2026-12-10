import Link from "next/link";
import { guias } from "@/lib/sistema/guia-rol";
import { requireAccess } from "@/lib/sistema/auth";
export default async function GuiaTrabajo() {
 const {profile}=await requireAccess();
 const guia=guias[profile.rol];
 return <>
  <header className="erp-section-header"><div><p className="erp-label">CAPACITACIÓN</p><h1>Guía de trabajo · {guia.titulo}</h1></div><Link className="btn btn-outline" href="/sistema/cuenta">Mi cuenta</Link></header>
  <p className="erp-notice">Para practicar usa exclusivamente el entorno de pruebas. Esta guía no registra ni cambia operaciones.</p>
  <ol className="space-y-3">{guia.pasos.map((p,i)=><li className="erp-panel erp-card" key={p.titulo}>
    <h2>{i+1}. {p.titulo}</h2><p>{p.detalle}</p><p className="erp-muted"><strong>Comprobar:</strong> {p.comprobar}</p>
    <Link className="btn btn-outline" href={p.href}>Abrir módulo</Link>
  </li>)}</ol>
  <p className="erp-muted">Si tienes dudas o un dato no concilia, detén la operación y consulta al responsable. No uses otro usuario para saltar permisos.</p>
 </>;
}
