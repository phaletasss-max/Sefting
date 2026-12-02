import { saveProduct } from "./actions";
import type { CatalogRow } from "./types";
export function ProductForm({ product, cost, categories }: {product?: CatalogRow; cost?: number|string|null; categories:{nombre:string;activo:boolean}[]}) {
 return <form action={saveProduct} className="erp-form erp-fields">
 <input type="hidden" name="id" value={product?.id ?? ""}/>
 <label>Código<input name="codigo" required maxLength={80} defaultValue={product?.codigo}/></label>
 <label>Nombre<input name="nombre" required maxLength={180} defaultValue={product?.nombre}/></label>
 <label>Categoría<select name="categoria" required defaultValue={product?.categoria??""}><option value="">Seleccionar</option>{categories.filter(c=>c.activo||c.nombre===product?.categoria).map(c=><option key={c.nombre} value={c.nombre}>{c.nombre||"(Histórica sin nombre)"}{!c.activo?" (inactiva)":""}</option>)}</select></label>
 <label>Marca<input name="marca" maxLength={100} defaultValue={product?.marca}/></label>
 <label>Unidad<input name="unidad" required maxLength={30} defaultValue={product?.unidad ?? "UND"}/></label>
 <label>Tipo<select name="tipo" defaultValue={product?.tipo ?? "almacenable"}>
 <option value="almacenable">Producto almacenable</option><option value="servicio">Servicio</option><option value="combo">Combo</option>
 </select></label>
 <label>Precio de venta (según configuración)<input type="number" min="0" step=".01" required name="precio" defaultValue={product?.precio ?? ""}/></label>
 <label>Costo privado<input type="number" min="0" step=".0001" name="costo" defaultValue={cost ?? ""}/></label>
 <label>Stock mínimo<input type="number" min="0" step=".0001" name="stock_minimo" required defaultValue={product?.stock_minimo ?? 0}/></label>
 <label>Descripción<textarea name="descripcion" maxLength={2000} defaultValue={product?.descripcion}/></label>
 <label><input type="checkbox" name="activo" defaultChecked={product?.activo ?? true}/> Activo</label>
 <label><input type="checkbox" name="afecta" defaultChecked={product?.afecto_igv ?? true}/> Afecto a IGV</label>
 <label><input type="checkbox" name="controla_stock" defaultChecked={product?.controla_stock ?? false}/> Controla stock (solo almacenable)</label>
 <label><input type="checkbox" name="publicar_web" defaultChecked={product?.publicar_web ?? false}/> Publicar en web cuando se habilite</label>
 <button className="btn">Guardar</button></form>;
}
