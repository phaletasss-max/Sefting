import {notFound} from "next/navigation";
import {z} from "zod";
import {requireAccess} from "@/lib/sistema/auth";
import {QuoteEditor} from "../../editor";
import type {QuoteLine} from "../../types";
export default async function Edit({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{error?:string}>}){
 const {client,profile}=await requireAccess();const id=z.uuid().safeParse((await params).id);
 if(!id.success||!["admin","vendedor"].includes(profile.rol))notFound();
 const expiry=await client.rpc("actualizar_vencimientos_erp",{p_documento:id.data});
 if(expiry.error)throw new Error("No se pudo actualizar la vigencia de cotizaciones");
 const [q,items,cfg]=await Promise.all([client.from("cotizaciones").select("id,visita_id,descripcion,vigente_hasta,estado,cotizacion_padre_id").eq("id",id.data).single(),client.from("cotizacion_items").select("producto_id,nombre,cantidad,descuento_pct,precio_unitario,afecto_igv").eq("cotizacion_id",id.data),client.from("configuracion_erp").select("max_descuento_vendedor").eq("clave","principal").single()]);
 if(!q.data||q.data.estado!=="borrador"||items.error||cfg.error)notFound();
 return <><h1>Editar cotización</h1>{(await searchParams).error&&<p role="alert">No se pudo guardar.</p>}<section className="erp-panel erp-card"><QuoteEditor id={q.data.id} visita={q.data.visita_id} padre={q.data.cotizacion_padre_id??""} descripcion={q.data.descripcion} vigente={q.data.vigente_hasta??""} initial={(items.data??[]) as QuoteLine[]} limit={profile.rol==="vendedor"?Math.min(Number(cfg.data.max_descuento_vendedor),Number(profile.max_descuento)):undefined}/></section></>;
}
