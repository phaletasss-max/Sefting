import { TablaDatos } from "@/components/sistema/tabla-datos";
import { requireAccess } from "@/lib/sistema/auth";
import { avisosCatalogo, leerCatalogo } from "@/lib/sistema/catalogo-completo";

/** Catálogo completo con filtros por columna, columnas a elegir y exportación (PT-38.1). */
export async function TablaCatalogo({
  tipo,
  termino,
}: {
  tipo: "almacenable" | "servicio";
  termino: string;
}) {
  const { client, profile } = await requireAccess();
  const servicio = tipo === "servicio";
  const ruta = servicio ? "/sistema/servicios" : "/sistema/productos";
  const r = await leerCatalogo(client, tipo, termino);
  if ("error" in r)
    return (
      <p className="erp-notice" role="alert">
        {avisosCatalogo[r.error]}
      </p>
    );
  return (
    <TablaDatos
      id={servicio ? "servicios" : "productos"}
      titulo={servicio ? "Servicios" : "Repuestos e insumos"}
      archivo={servicio ? "sefting-servicios" : "sefting-repuestos"}
      vacio="No hay artículos con ese filtro."
      columnas={[
        { id: "nombre", titulo: "Nombre", enlace: "ruta", ancho: 42 },
        { id: "categoria", titulo: "Categoría", tipo: "opcion", ancho: 24 },
        ...(servicio
          ? []
          : [
              { id: "marca", titulo: "Marca", tipo: "opcion" as const },
              { id: "sku", titulo: "SKU" },
              { id: "codigo", titulo: "Código de barras", oculta: true },
            ]),
        { id: "unidad", titulo: "Unidad", oculta: servicio },
        { id: "precio", titulo: "Precio de venta", tipo: "dinero" },
        ...(profile.rol === "admin"
          ? [
              {
                id: "costo",
                titulo: "Costo",
                tipo: "dinero" as const,
                oculta: true,
              },
            ]
          : []),
        { id: "estado", titulo: "Estado", tipo: "opcion" },
        { id: "descripcion", titulo: "Descripción", oculta: true, ancho: 50 },
      ]}
      filas={r.filas.map((f) => ({
        nombre: f.nombre,
        ruta: `${ruta}?${new URLSearchParams({ q: f.nombre.slice(0, 80) })}`,
        categoria: f.categoria,
        marca: f.marca,
        sku: f.sku,
        codigo: f.codigo_barras,
        unidad: f.unidad,
        precio: f.precio_minorista,
        ...(profile.rol === "admin" ? { costo: f.costo } : {}),
        estado: f.activo ? "Activo" : "Inactivo",
        descripcion: f.descripcion,
      }))}
    />
  );
}
