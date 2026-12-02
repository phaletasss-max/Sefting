import { Catalog } from "./catalog";
export default async function Products({searchParams}:{searchParams:Promise<{q?:string;pagina?:string}>}) {
 return <Catalog searchParams={searchParams}/>;
}
