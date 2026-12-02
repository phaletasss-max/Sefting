import { Catalog } from "../productos/catalog";
export default async function Services({searchParams}:{searchParams:Promise<{q?:string;pagina?:string}>}) {
 return <Catalog searchParams={searchParams} services/>;
}
