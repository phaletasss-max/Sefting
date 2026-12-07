import type {Metadata} from "next";
import {leerCotizacionCliente} from "@/lib/sistema/enlace-cliente-servidor";
import {RespuestaCliente} from "./respuesta";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Aprobación de cotización",robots:{index:false,follow:false},referrer:"no-referrer",openGraph:null};
export default async function CotizacionCliente({params}:{params:Promise<{token:string}>}){
 const {token}=await params;
 const d=await leerCotizacionCliente(token);
 return <main className="mx-auto max-w-2xl p-5 space-y-5">
  <h1 className="text-2xl font-bold">Sefting · Cotización adicional</h1>
  {!d?<p role="status">El enlace no está disponible. Solicita uno nuevo al taller.</p>:<RespuestaCliente token={token} datos={d}/>}
 </main>;
}
