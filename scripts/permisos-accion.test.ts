import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp, type UsuarioPrueba } from "./erp-prueba-fixture.ts";

// PT-12.1: permisos por defecto = los que había antes de la matriz.
const porDefecto: Record<string, string[]> = {
  "stock.ajustar": ["admin"],
  "almacen.gestionar": ["admin"],
  "transferencia.enviar": ["admin", "vendedor", "caja"],
  "transferencia.recibir": ["admin", "vendedor", "caja"],
  "transferencia.anular": ["admin"],
  "conteo.registrar": ["admin", "vendedor", "caja"],
  "conteo.aprobar": ["admin"],
  "conteo.anular": ["admin"],
  "producto.gestionar": ["admin"],
  "proveedor.gestionar": ["admin"],
  "compra.registrar": ["admin"],
  "compra.recibir": ["admin"],
  "compra.anular": ["admin"],
  "venta.anular": ["admin"],
  "descuento.autorizar": ["admin"],
  "cotizacion.aprobar": ["admin", "vendedor"],
  "entrega.autorizar": ["admin"],
  "ot.cancelar": ["admin", "vendedor"],
  "caja.reabrir": ["admin"],
  "permisos.gestionar": ["admin"],
};

// Una llamada por acción conectada. Los argumentos no importan: el permiso se revisa primero.
const z = "00000000-0000-4000-8000-0000000000ff";
const llamadas: Record<string, string> = {
  "stock.ajustar": `select public.ajustar_stock_erp('${z}','x','x',1)`,
  "almacen.gestionar": `select public.editar_almacen_erp('${z}','Almacén',null,null)`,
  "transferencia.enviar": `select public.enviar_transferencia_erp('${z}','a','b','[]'::jsonb,null)`,
  "transferencia.recibir": `select public.recibir_transferencia_erp('${z}',null,null)`,
  "transferencia.anular": `select public.anular_transferencia_erp('${z}','motivo')`,
  "conteo.registrar": `select public.cerrar_conteo_erp('${z}',false)`,
  "conteo.aprobar": `select public.aprobar_conteo_erp('${z}')`,
  "conteo.anular": `select public.anular_conteo_erp('${z}','motivo')`,
  "producto.gestionar": `select public.guardar_categoria_producto_erp(null,'',null)`,
  "proveedor.gestionar": `select public.crear_proveedor_erp(null,'',null,null)`,
  "compra.registrar": `select public.editar_compra_erp('${z}','[]'::jsonb)`,
  "compra.recibir": `select public.recibir_compra_erp('${z}',null,null)`,
  "compra.anular": `select public.anular_compra_erp('${z}','motivo')`,
};

test("la matriz rol × acción reproduce los permisos de antes y cada función la respeta", async () => {
  const { db, usar } = await baseErp();
  try {
    await db.exec("reset role");
    const { rows } = await db.query<{
      accion: string;
      roles: string[];
      conectada: boolean;
    }>(`select a.codigo as accion, a.conectada,
          coalesce(array_agg(p.rol order by p.rol) filter (where p.permitido), '{}') as roles
        from public.acciones_sistema a join public.permisos_rol p on p.accion = a.codigo
        group by a.codigo, a.conectada`);
    assert.deepEqual(
      Object.fromEntries(rows.map((r) => [r.accion, r.roles])),
      Object.fromEntries(
        Object.entries(porDefecto).map(([a, r]) => [a, [...r].sort()]),
      ),
    );
    const { rows: filas } = await db.query<{ n: number }>(
      "select count(*)::int as n from public.permisos_rol",
    );
    assert.equal(filas[0].n, Object.keys(porDefecto).length * 4);
    // Toda acción conectada tiene su prueba; las demás siguen con el rol fijo.
    assert.deepEqual(
      rows
        .filter((r) => r.conectada && r.accion !== "permisos.gestionar")
        .map((r) => r.accion)
        .sort(),
      Object.keys(llamadas).sort(),
    );

    const roles: UsuarioPrueba[] = ["admin", "vendedor", "caja", "mecanico"];
    for (const [accion, sql] of Object.entries(llamadas))
      for (const rol of roles) {
        await usar(rol);
        const { rows: puede } = await db.query<{ ok: boolean }>(
          "select privado.puede($1) as ok",
          [accion],
        );
        const permitido = porDefecto[accion].includes(rol);
        assert.equal(puede[0].ok, permitido, `${accion} · ${rol}`);
        const error = await db.query(sql).then(
          () => null,
          (e: { message: string; code?: string; hint?: string }) => e,
        );
        if (permitido)
          assert.ok(
            !error || error.code !== "42501",
            `${accion} · ${rol}: ${error?.message}`,
          );
        else {
          assert.equal(error?.message, "Acceso denegado", `${accion} · ${rol}`);
          assert.equal(error?.code, "42501");
          assert.equal(error?.hint, "permiso:" + accion);
        }
      }

    // Sin rol activo (admin sin 2FA) no hay permisos.
    await db.exec("reset role; set role authenticated");
    await db.query("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify({ aal: "aal1" }),
    ]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      "00000000-0000-4000-8000-000000003201",
    ]);
    assert.equal(
      (
        await db.query<{ ok: boolean }>(
          "select privado.puede('stock.ajustar') as ok",
        )
      ).rows[0].ok,
      false,
    );

    // Cambiar la fila cambia el acceso de inmediato.
    await db.exec(
      "reset role; update public.permisos_rol set permitido = true where rol = 'vendedor' and accion = 'compra.anular'",
    );
    await usar("vendedor");
    await assert.rejects(
      db.query(llamadas["compra.anular"]),
      /Orden no encontrada/,
    );
    // Nadie escribe la matriz directamente.
    for (const rol of roles) {
      await usar(rol);
      await assert.rejects(
        db.query(
          "update public.permisos_rol set permitido = true where accion = 'stock.ajustar'",
        ),
        /permission denied/,
      );
    }
    // El vendedor solo ve los permisos de su rol; el admin, todos.
    await usar("vendedor");
    const propios = await db.query<{ rol: string }>(
      "select distinct rol from public.permisos_rol",
    );
    assert.deepEqual(
      propios.rows.map((r) => r.rol),
      ["vendedor"],
    );
    await usar("admin");
    const todos = await db.query<{ n: number }>(
      "select count(distinct rol)::int as n from public.permisos_rol",
    );
    assert.equal(todos.rows[0].n, 4);
  } finally {
    await db.close();
  }
});
