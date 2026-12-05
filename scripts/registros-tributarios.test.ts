import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp, usuariosPrueba } from "./erp-prueba-fixture.ts";
import {
  hojasRegistroCompras,
  hojasRegistroVentas,
  registroCompras,
  registroVentas,
} from "../src/lib/sistema/registros-tributarios.ts";
import { crearXlsx } from "../src/lib/sistema/xlsx.ts";

// Clientes, proveedores y comprobantes ficticios.

test("los registros de ventas y compras cuadran con el dashboard y usan el régimen del periodo", async () => {
  const { db, usar } = await baseErp();
  const admin = usuariosPrueba.admin;
  const v = (n: number) => `00000000-0000-4000-8000-0000000032c${n}`;
  const c = (n: number) => `00000000-0000-4000-8000-0000000032d${n}`;
  const proveedor = "00000000-0000-4000-8000-0000000032e1";
  const periodo = (
    await db.query<{ p: string }>(
      "select to_char(now() at time zone 'America/Lima','YYYY-MM') as p",
    )
  ).rows[0].p;
  const ventas = async (p: string) =>
    (
      await db.query<{ r: unknown }>(
        "select public.registro_ventas_erp($1) as r",
        [p],
      )
    ).rows[0].r;
  const compras = async (p: string) =>
    (
      await db.query<{ r: unknown }>(
        "select public.registro_compras_erp($1) as r",
        [p],
      )
    ).rows[0].r;
  try {
    await usar("admin");
    await db.query(
      "select public.cambiar_regimen_tributario('RER', date '2025-01-01', 'Inicio de actividades', true)",
    );
    await db.query(
      "select public.cambiar_regimen_tributario('NRUS', date '2025-06-01', 'Indicación del contador', true)",
    );
    await db.query(
      "select public.cambiar_regimen_tributario('RMT', date_trunc('month', now() at time zone 'America/Lima')::date, 'Indicación del contador', true)",
    );
    await db.exec(`
      reset role;
      insert into public.ventas_taller(id,cliente,documento,subtotal,igv,registrada,registrada_por,solicitud_mostrador) values
        ('${v(1)}','Empresa Ficticia SAC','20000000011',100,18,now(),'${admin}','[]'),
        ('${v(2)}','Persona Ficticia','12345678',50,9,now(),'${admin}','[]'),
        ('${v(3)}','Empresa Anulada SAC','20000000033',200,36,now(),'${admin}','[]'),
        ('${v(4)}','Persona Rechazada','87654321',10,1.8,now(),'${admin}','[]'),
        ('${v(5)}','Interna sin comprobante',null,999,0,now(),'${admin}','[]'),
        ('${v(6)}','Periodo anterior','11223344',20,3.6,timestamp '2025-07-10 12:00' at time zone 'America/Lima','${admin}','[]');
      insert into public.series_cpe_erp(ambiente,serie,siguiente) values
        ('produccion','F001',10),('produccion','B001',10),('produccion','FC01',10),('pruebas','B001',10);
      insert into public.cpe_ventas_erp(id,venta_id,ambiente,tipo,serie,numero,estado,receptor,documento,direccion,fecha_emision,creado_por) values
        ('${c(1)}','${v(1)}','produccion','factura','F001',1,'aceptado','Empresa Ficticia SAC','20000000011','Calle 1',(now() at time zone 'America/Lima')::date,'${admin}'),
        ('${c(2)}','${v(2)}','produccion','boleta','B001',1,'aceptado','Persona Ficticia','12345678','',(now() at time zone 'America/Lima')::date,'${admin}'),
        ('${c(3)}','${v(3)}','produccion','factura','F001',2,'aceptado','Empresa Anulada SAC','20000000033','Calle 3',(now() at time zone 'America/Lima')::date,'${admin}'),
        ('${c(4)}','${v(4)}','produccion','boleta','B001',2,'rechazado','Persona Rechazada','87654321','',(now() at time zone 'America/Lima')::date,'${admin}'),
        ('${c(6)}','${v(6)}','produccion','boleta','B001',3,'aceptado','Periodo anterior','11223344','',date '2025-07-10','${admin}');
      insert into public.notas_credito_erp(venta_id,cpe_id,ambiente,tipo_afectado,serie,numero,tipo_nota,motivo,estado,fecha_emision,creado_por)
        values ('${v(3)}','${c(3)}','produccion','factura','FC01',1,'01','Anulación de la operación','aceptado',(now() at time zone 'America/Lima')::date,'${admin}');
      insert into public.proveedores_erp(id,nombre,ruc,creado_por) values ('${proveedor}','Proveedor Ficticio SAC','20000000099','${admin}');
      insert into public.compras_erp(id,proveedor_id,proveedor_nombre,total,creada_por,recibida_en,recibida_por,referencia_proveedor) values
        (gen_random_uuid(),'${proveedor}','Proveedor Ficticio SAC',118,'${admin}',now(),'${admin}','F001-123'),
        (gen_random_uuid(),'${proveedor}','Proveedor Ficticio SAC',50,'${admin}',now() - interval '400 days','${admin}',null),
        (gen_random_uuid(),'${proveedor}','Proveedor Ficticio SAC',70,'${admin}',null,null,null);
    `);

    await usar("vendedor");
    await assert.rejects(ventas(periodo), /Acceso denegado/);
    await assert.rejects(compras(periodo), /Acceso denegado/);
    await usar("caja");
    await assert.rejects(ventas("2025-13"), /Periodo inválido/);

    const rv = registroVentas.parse(await ventas(periodo));
    assert.equal(rv.regimen, "RMT");
    assert.equal(rv.aplica, true);
    assert.equal(rv.cantidad, 5);
    assert.equal(rv.no_aceptados, 1);
    assert.equal(rv.total, 177);
    assert.equal(rv.base, 150);
    const nota = rv.filas.find((f) => f.tipo === "07");
    assert.equal(nota?.modifica, "01 F001-2");
    assert.equal(nota?.total, -236);
    assert.equal(
      rv.filas.find((f) => f.serie === "F001" && f.numero === 2)?.nota_credito,
      "FC01-1",
    );

    // El total del registro del mes es igual a las ventas del mes en la vista RUC del dashboard.
    const dashboard = (
      await db.query<{ d: { doce_meses: { mes: string; ventas: string }[] } }>(
        "select public.dashboard_erp('ruc', extract(year from now() at time zone 'America/Lima')::int) as d",
      )
    ).rows[0].d;
    const mes = dashboard.doce_meses.find((m) => m.mes === periodo);
    assert.equal(Number(mes?.ventas), rv.total);

    // Un mes anterior usa el régimen de ese mes: con Nuevo RUS no aplica.
    const anterior = registroVentas.parse(await ventas("2025-07"));
    assert.equal(anterior.regimen, "NRUS");
    assert.equal(anterior.aplica, false);
    assert.equal(anterior.total, 23.6);
    assert.equal(registroVentas.parse(await ventas("2025-03")).regimen, "RER");

    const rc = registroCompras.parse(await compras(periodo));
    assert.equal(rc.cantidad, 1);
    assert.deepEqual([rc.base, rc.igv, rc.total], [100, 18, 118]);
    assert.equal(rc.filas[0].documento, "20000000099");
    assert.equal(rc.filas[0].referencia, "F001-123");
    assert.equal(rc.sin_referencia, 0);

    // Exportación a Excel con los mismos datos.
    const hv = hojasRegistroVentas(rv);
    assert.equal(hv[0].filas.length, rv.filas.length + 2);
    assert.deepEqual(hv[0].filas.at(-1)?.slice(7, 10), [150, 27, 177]);
    const hc = hojasRegistroCompras(rc);
    assert.equal(hc[0].filas[0][7], "Base imponible (estimada)");
    const libro = Buffer.from(crearXlsx([...hv, ...hc]));
    assert.equal(libro.readUInt32LE(0), 0x04034b50);
  } finally {
    await db.close();
  }
});
