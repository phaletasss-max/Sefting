
import {requireAccess} from "@/lib/sistema/auth";
import {renderActa} from "@/lib/sistema/actas-pdf";
import {prepararLogo} from "@/lib/sistema/documentos-venta/logo";
import type {DatosActaVisita} from "@/lib/sistema/actas";
export async function GET(_request:Request,{params}:{params:Promise<{tipo:string}>}){
 const {profile}=await requireAccess();
 const {tipo}=await params;
 if(profile.rol==="mecanico"||(tipo!=="ingreso"&&tipo!=="salida"))return new Response(null,{status:404});
 const datos:DatosActaVisita={visita:{id:"",ingreso:"",salida:null,estado:""},empresa:null,cliente:{nombre:"",documento:null,telefono:null},vehiculo:{placa:"____________",marca:"",modelo:"",anio:null,color:null,vin:null},actas:[],cotizacion:null,orden:null,trabajos:[]};
 const pdf=await renderActa(datos,tipo,await prepararLogo({},false),true);
 return new Response(Buffer.from(pdf),{headers:{"Content-Type":"application/pdf","Content-Disposition":"inline; filename=plantilla-acta-"+tipo+".pdf","Cache-Control":"private, no-store"}});
}
