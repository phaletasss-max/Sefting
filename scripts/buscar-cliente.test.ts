import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp } from "./erp-prueba-fixture.ts";
import {
  buscarClientes,
  maximoResultados,
  textoBusquedaCliente,
} from "../src/lib/sistema/buscar-cliente.ts";

type Base = Awaited<ReturnType<typeof baseErp>>["db"];

/** Traduce a SQL las pocas llamadas de supabase-js que usa la búsqueda. */
function clienteDePrueba(db: Base) {
  return {
    from: (vista: string) => ({
      select: (columnas: string) => {
        const filtros: string[] = [];
        const valores: unknown[] = [];
        const orden: string[] = [];
        const consulta = {
          eq(columna: string, valor: unknown) {
            valores.push(valor);
            filtros.push(`${columna} = $${valores.length}`);
            return consulta;
          },
          ilike(columna: string, patron: string) {
            valores.push(patron);
            filtros.push(`${columna} ilike $${valores.length}`);
            return consulta;
          },
          order(columna: string) {
            orden.push(columna);
            return consulta;
          },
          async limit(n: number) {
            const base = `from public.${vista} where ${filtros.join(" and ")}`;
            const total = await db.query<{ n: number }>(
              `select count(*)::int as n ${base}`,
              valores,
            );
            const filas = await db.query(
              `select ${columnas} ${base} order by ${orden.join(",")} limit ${n}`,
              valores,
            );
            return { data: filas.rows, count: total.rows[0].n, error: null };
          },
        };
        return consulta;
      },
    }),
  };
}

test("PT-39.2: el texto corto o solo con comodines no busca", async () => {
  for (const texto of ["", " a ", "%%__", null, undefined, 12])
    assert.equal(textoBusquedaCliente(texto), null);
  assert.equal(textoBusquedaCliente(" 20.000.000-011 "), "20000000011");
  assert.deepEqual(await buscarClientes({}, "a"), { estado: "corto" });
});

test("PT-39.2: se encuentra a cualquier cliente aunque haya más de 250", async () => {
  const { db, usar } = await baseErp();
  const client = clienteDePrueba(db);
  const buscar = async (texto: string, inactivos = false) => {
    const r = await buscarClientes(client, texto, inactivos);
    if (r.estado !== "listo") assert.fail(r.estado);
    return r;
  };
  try {
    await db.exec(`
      insert into public.clientes(nombre, documento, telefono)
        select 'Prueba ' || lpad(n::text, 3, '0'), (70000000 + n)::text, '9000' || lpad(n::text, 5, '0')
        from generate_series(1, 300) n;
      insert into public.clientes(nombre, documento) values ('Zúñiga Último', '79999999');
      insert into public.clientes(nombre, documento, activo) values ('Zúñiga Inactivo', '79999998', false);`);
    await usar("vendedor");

    // Está después del puesto 250 por nombre: la lista anterior no lo mostraba.
    assert.deepEqual(
      (await buscar("zuniga")).clientes.map((c) => c.nombre),
      ["Zúñiga Último"],
    );
    assert.equal((await buscar("70000300")).clientes[0].nombre, "Prueba 300");
    assert.equal((await buscar("900000299")).clientes[0].nombre, "Prueba 299");

    const muchos = await buscar("prueba");
    assert.equal(muchos.clientes.length, maximoResultados);
    assert.equal(muchos.total, 300);

    // Un inactivo solo sale al filtrar listados, nunca al asignar propietario.
    assert.equal((await buscar("79999998")).total, 0);
    assert.equal((await buscar("79999998", true)).total, 1);

    await usar("mecanico");
    assert.equal((await buscar("prueba")).total, 0);
  } finally {
    await db.close();
  }
});
