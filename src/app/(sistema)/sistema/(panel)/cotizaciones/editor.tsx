"use client";
import { useState } from "react";
import { findQuoteProducts, saveQuote } from "./actions";
import type { ProductChoice,QuoteLine } from "./types";
type Row={key:number;product:ProductChoice;qty:string;pct:string};
export function QuoteEditor({id="",visita,padre="",descripcion="",vigente="",initial=[],limit}:{id?:string;visita:string;padre?:string;descripcion?:string;vigente?:string;initial?:QuoteLine[];limit?:number}){
 const [rows,setRows]=useState<Row[]>(initial.map((r,i)=>({key:i,product:{id:r.producto_id,codigo:"",nombre:r.nombre,precio:r.precio_unitario,afecto_igv:r.afecto_igv},qty:String(r.cantidad),pct:String(r.descuento_pct)})));
 const [seq,setSeq]=useState(initial.length);
 const [term,setTerm]=useState("");
 const [results,setResults]=useState<ProductChoice[]>([]);
 const [loading,setLoading]=useState(false);
 const [message,setMessage]=useState("");
 async function search(){
  setLoading(true);setMessage("");
  try{const data=await findQuoteProducts(term);setResults(data);if(!data.length)setMessage("Sin resultados con precio configurado.");}
  catch{setMessage("No se pudo buscar.");}finally{setLoading(false);}
 }
 function add(product:ProductChoice){setRows(old=>[...old,{key:seq,product,qty:"1",pct:"0"}]);setSeq(n=>n+1);}
 function change(key:number,field:"qty"|"pct",value:string){setRows(old=>old.map(r=>r.key===key?{...r,[field]:value}:r));}
 const exceeded=limit!==undefined&&rows.some(r=>Number(r.pct)>limit);
 return <form action={saveQuote} className="erp-form">
 <input type="hidden" name="id" value={id}/><input type="hidden" name="visita_id" value={visita}/><input type="hidden" name="padre_id" value={padre}/>
 <label>Descripción<textarea name="descripcion" required minLength={2} maxLength={1000} defaultValue={descripcion}/></label>
 <label>Vigente hasta (opcional)<input type="date" name="vigente_hasta" defaultValue={vigente}/></label>
 <div className="erp-panel erp-card"><h2>Agregar productos y servicios</h2><label>Nombre o código<input value={term} onChange={e=>setTerm(e.target.value)} maxLength={80}/></label><button className="btn btn-outline" type="button" disabled={loading||term.trim().length<2} onClick={search}>{loading?"Buscando…":"Buscar"}</button>
 {message&&<p role="status">{message}</p>}
 <ul>{results.map(p=><li key={p.id} className="flex gap-2 items-center"><span>{p.nombre} · S/ {p.precio}</span><button type="button" className="btn btn-outline" disabled={rows.length>=100} onClick={()=>add(p)}>Añadir</button></li>)}</ul></div>
 <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Concepto</th><th>Cantidad</th><th>Precio de referencia</th><th>Descuento %</th><th>Acción</th></tr></thead><tbody>{rows.map(r=><tr key={r.key}><td>{r.product.nombre}<input type="hidden" name="producto_id" value={r.product.id}/></td><td><input aria-label={"Cantidad de "+r.product.nombre} name="cantidad" type="number" required min=".0001" step=".0001" value={r.qty} onChange={e=>change(r.key,"qty",e.target.value)}/></td><td>{r.product.precio}</td><td><input aria-label={"Descuento de "+r.product.nombre} name="descuento_pct" type="number" min="0" max="100" step=".01" required value={r.pct} onChange={e=>change(r.key,"pct",e.target.value)}/></td><td><button className="btn btn-outline" type="button" onClick={()=>setRows(old=>old.filter(x=>x.key!==r.key))}>Quitar</button></td></tr>)}</tbody></table></div>
 {exceeded&&<p className="erp-notice" role="status">El descuento supera tu límite ({limit}%). Requerirá autorización de administración antes de enviar.</p>}
 <p className="erp-muted">El servidor aplica el precio vigente del catálogo, los impuestos y el redondeo por línea al guardar.</p>
 <button className="btn" disabled={!rows.length}>Guardar borrador</button>
 </form>;
}
