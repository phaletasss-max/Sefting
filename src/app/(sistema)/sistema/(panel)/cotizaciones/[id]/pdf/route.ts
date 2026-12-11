import {respuestaPdfCotizacion} from "@/lib/sistema/pdf-cotizacion-servidor";
export async function GET(req:Request,context:{params:Promise<{id:string}>}){
 return respuestaPdfCotizacion(req,context);
}
