// Datos ficticios de la demostración local (scripts/demo/servidor.mjs). Personas, empresas,
// documentos y placas son inventados. Se registran con las mismas funciones que usa el panel;
// solo las fechas se mueven después, para que los gráficos tengan historia.
import { randomUUID } from "node:crypto";
import { usuariosPrueba } from "../erp-prueba-fixture.ts";
import { aprobarCalidadSql } from "../taller-fixture.ts";
import {
  actaDesdeFormulario,
  puntosRevision,
} from "../../src/lib/sistema/actas.ts";

const nombres = {
  admin: "Andrea Salas",
  caja: "Milagros Rojas",
  vendedor: "Diego Paredes",
  vendedor2: "Karla Méndez",
  mecanico: "Julio Cárdenas",
};

// código, nombre, categoría, marca, costo, precio, stock, mínimo
const repuestos = [
  [
    "FRE-001",
    "Pastillas de freno delanteras",
    "Frenos",
    "Brembo",
    92,
    165,
    34,
    8,
  ],
  ["FRE-002", "Disco de freno ventilado", "Frenos", "TRW", 138, 235, 18, 4],
  [
    "FRE-003",
    "Líquido de frenos DOT 4 500 ml",
    "Frenos",
    "Bosch",
    17,
    32,
    40,
    10,
  ],
  [
    "ACE-001",
    "Aceite sintético 5W-30 galón",
    "Lubricantes",
    "Mobil",
    118,
    189,
    62,
    12,
  ],
  [
    "ACE-002",
    "Aceite semisintético 10W-40 galón",
    "Lubricantes",
    "Castrol",
    84,
    139,
    48,
    12,
  ],
  ["FIL-001", "Filtro de aceite", "Filtros", "Mann", 16, 34, 85, 15],
  ["FIL-002", "Filtro de aire", "Filtros", "Mann", 24, 49, 52, 10],
  ["FIL-003", "Filtro de combustible diésel", "Filtros", "Bosch", 46, 85, 6, 8],
  [
    "SUS-001",
    "Amortiguador delantero",
    "Suspensión",
    "Monroe",
    168,
    285,
    16,
    4,
  ],
  ["SUS-002", "Terminal de dirección", "Suspensión", "555", 38, 72, 3, 6],
  ["ELE-001", "Batería 12V 70Ah", "Eléctrico", "Etna", 265, 399, 12, 3],
  ["ELE-002", "Bujía de iridio", "Eléctrico", "NGK", 29, 55, 70, 16],
  ["MOT-001", "Kit de distribución", "Motor", "Gates", 310, 495, 2, 3],
  [
    "REF-001",
    "Refrigerante orgánico galón",
    "Refrigeración",
    "Prestone",
    36,
    64,
    38,
    8,
  ],
];
const servicios = [
  ["SER-001", "Mantenimiento preventivo 10 000 km", 120, 120],
  ["SER-002", "Cambio de pastillas de freno", 80, 60],
  ["SER-003", "Alineamiento y balanceo", 110, 75],
  ["SER-004", "Diagnóstico electrónico con escáner", 90, 45],
  ["SER-005", "Cambio de amortiguadores", 160, 120],
  ["SER-006", "Cambio de kit de distribución", 380, 300],
  ["SER-007", "Afinamiento electrónico", 180, 120],
  ["SER-008", "Cambio de embrague", 420, 360],
];
// cliente, documento, teléfono, placa, marca, modelo, año, color, km, motivo
const vehiculos = [
  [
    "Transportes Valle Mantaro S.A.C.",
    "20600000021",
    "900100101",
    "W4K218",
    "Toyota",
    "Hilux",
    2021,
    "Blanco",
    84210,
    "Mantenimiento de 85 000 km",
    "entregado",
  ],
  [
    "Rosa Quispe Huamán",
    "40000011",
    "900100102",
    "BFT451",
    "Hyundai",
    "Accent",
    2019,
    "Plata",
    61840,
    "Chirrido al frenar",
    "listo",
  ],
  [
    "Constructora Altura S.A.C.",
    "20600000048",
    "900100103",
    "X2R907",
    "Nissan",
    "Frontier",
    2020,
    "Gris",
    97320,
    "Golpeteo en la suspensión",
    "en_proceso",
  ],
  [
    "Luis Pérez Ccanto",
    "40000013",
    "900100104",
    "AKZ132",
    "Kia",
    "Rio",
    2018,
    "Rojo",
    73500,
    "Testigo de motor encendido",
    "en_proceso",
  ],
  [
    "Agroandina del Centro E.I.R.L.",
    "20600000064",
    "900100105",
    "W7M340",
    "Mitsubishi",
    "L200",
    2022,
    "Negro",
    45980,
    "Afinamiento y cambio de filtros",
    "aprobado",
  ],
  [
    "Marisol Inga Torres",
    "40000015",
    "900100106",
    "CDL789",
    "Suzuki",
    "Swift",
    2020,
    "Azul",
    38770,
    "Cambio de batería",
    "cotizado",
  ],
  [
    "Carlos Baldeón Rivas",
    "40000016",
    "900100107",
    "F5N226",
    "Volkswagen",
    "Amarok",
    2017,
    "Blanco",
    128400,
    "Vibración al acelerar",
    "cotizado",
  ],
  [
    "Colegio Horizonte S.A.C.",
    "20600000081",
    "900100108",
    "B9T604",
    "Hyundai",
    "H-1",
    2018,
    "Plata",
    142600,
    "Revisión de frenos",
    "diagnostico",
  ],
  [
    "Elena Romaní Soto",
    "40000018",
    "900100109",
    "AYB517",
    "Toyota",
    "Yaris",
    2021,
    "Gris",
    29150,
    "Mantenimiento de 30 000 km",
    "diagnostico",
  ],
  [
    "Pedro Laura Campos",
    "40000019",
    "900100110",
    "D3H865",
    "Chevrolet",
    "Sail",
    2016,
    "Beige",
    118900,
    "Pérdida de refrigerante",
    "ingresado",
  ],
];
const trabajos = {
  W4K218: [
    ["SER-001", 1],
    ["ACE-001", 2],
    ["FIL-001", 1],
    ["FIL-002", 1],
  ],
  BFT451: [
    ["SER-002", 1],
    ["FRE-001", 1],
    ["FRE-003", 1],
  ],
  X2R907: [
    ["SER-005", 1],
    ["SUS-001", 2],
    ["SER-003", 1],
  ],
  AKZ132: [
    ["SER-004", 1],
    ["SER-007", 1],
    ["ELE-002", 4],
  ],
  W7M340: [
    ["SER-007", 1],
    ["FIL-001", 1],
    ["FIL-002", 1],
    ["ACE-001", 2],
  ],
  CDL789: [
    ["SER-004", 1],
    ["ELE-001", 1],
  ],
  F5N226: [
    ["SER-008", 1],
    ["SER-003", 1],
  ],
};

/** Acta con todos los puntos «bien», como la envía el formulario del panel. */
function acta(firmante, tipo) {
  const resultado = actaDesdeFormulario(
    {
      combustible: "1/2",
      ...Object.fromEntries(
        puntosRevision.map(([clave]) => [`revision_${clave}`, "bien"]),
      ),
      llaves: "1",
      objetos: "Gata y llave de ruedas",
      firmante_nombre: firmante,
      firmante_documento: "40000099",
      firmante_calidad: "representante",
      ...(tipo === "salida" && { conforme: "si" }),
    },
    tipo,
  );
  if (!resultado.ok) throw new Error(resultado.error);
  return resultado.datos;
}

/** Generador fijo: la demostración sale igual cada vez. */
function azar(semilla) {
  return () => {
    semilla = (semilla * 1664525 + 1013904223) % 4294967296;
    return semilla / 4294967296;
  };
}

export async function poblar(db, usar) {
  const r = azar(20261);
  const uno = async (sql, v = []) => (await db.query(sql, v)).rows[0]?.r;
  const precio = Object.fromEntries([
    ...repuestos.map((p) => [
      p[0],
      { nombre: p[1], tipo: "almacenable", unidad: "NIU", precio: p[5] },
    ]),
    ...servicios.map((s) => [
      s[0],
      { nombre: s[1], tipo: "servicio", unidad: "ZZ", precio: s[2] },
    ]),
  ]);

  // Base: nombres, catálogo, existencias y empresa.
  await db.exec("reset role");
  for (const [u, nombre] of Object.entries(nombres))
    await db.query("update public.perfiles set nombre=$2 where id=$1", [
      usuariosPrueba[u],
      nombre,
    ]);
  for (const [c, n, cat, marca, costo, p, stock, min] of repuestos) {
    await db.query(
      `insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista,sku,stock_minimo,stock_maximo)
       values ($1,$2,$3,$4,'','NIU','almacenable',true,$5,$6,$1,$7,$8)`,
      [c, n, cat, marca, costo, p, min, min * 8],
    );
    // Existencias con holgura para cubrir las ventas pasadas de la demostración.
    await db.query("insert into public.existencias values ($1,$2,'ALM01',$3)", [
      "E-" + c,
      c,
      stock + 400,
    ]);
  }
  for (const [c, n, p, min] of servicios)
    await db.query(
      `insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista,tiempo_estandar_min)
       values ($1,$2,'Servicios','Taller','','ZZ','servicio',true,0,$3,$4)`,
      [c, n, p, min],
    );
  await usar("admin");
  await db.query("select public.actualizar_empresa_erp($1)", [
    {
      nombre: "Taller de Demostración S.A.C.",
      nombre_comercial: "Sefting (demostración)",
      ruc: "20600000005",
      direccion: "Av. Ficticia 123",
      ciudad: "Huancayo",
      telefono: "064 000000",
      telefono_secundario: "",
      whatsapp: "51900000000",
      email: "demo@ejemplo.pe",
      rubro: "Mecánica automotriz",
      eslogan: "Datos de demostración",
      cuentas_bancarias: "",
    },
  ]);

  // Compras a proveedores.
  const proveedores = [];
  for (const [n, ruc] of [
    ["Repuestos Andinos S.A.C.", "20600000102"],
    ["Lubricantes del Centro E.I.R.L.", "20600000129"],
    ["Importadora Motriz S.A.", "20600000145"],
  ]) {
    const id = randomUUID();
    await db.query("select public.crear_proveedor_erp($1,$2,$3,null)", [
      id,
      n,
      ruc,
    ]);
    proveedores.push(id);
  }
  const compras = [];
  for (let m = 11; m >= 0; m--) {
    const id = randomUUID();
    const lineas = [0, 1, 2].map((k) => {
      const p = repuestos[(m * 3 + k * 5) % repuestos.length];
      return {
        producto: p[0],
        almacen: "ALM01",
        cantidad: String(6 + Math.floor(r() * 10)),
        costo: String(p[4]),
      };
    });
    await db.query("select public.crear_compra_erp($1,$2,$3)", [
      id,
      proveedores[m % 3],
      JSON.stringify(lineas),
    ]);
    if (
      (await uno("select public.enviar_compra_aprobacion($1) as r", [id])) !==
      "aprobada"
    )
      await db.query("select public.aprobar_compra_erp($1)", [id]);
    if (m === 0) continue; // la última queda por recibir
    await db.query("select public.recibir_compra_erp($1,null,null)", [id]);
    const deuda = await uno(
      "select total::text as r from public.compras_erp where id=$1",
      [id],
    );
    if (m > 1)
      await db.query(
        "select public.pagar_compra_erp($1,$2,$3,'transferencia',$4)",
        [randomUUID(), id, deuda, "PAGO-" + m],
      );
    compras.push([id, m]);
  }

  // Caja abierta y ventas de mostrador repartidas en los últimos doce meses.
  await usar("caja");
  await db.query("select public.abrir_turno_caja($1,200)", [randomUUID()]);
  const ventas = [];
  const medios = ["efectivo", "yape", "tarjeta", "transferencia"];
  for (let m = 12; m >= 0; m--) {
    const cuantas = 9 + Math.round((12 - m) * 0.8 + r() * 4);
    for (let i = 0; i < cuantas; i++) {
      const id = randomUUID();
      const usados = new Set();
      const items = [];
      for (let k = 0; k < 1 + Math.floor(r() * 3); k++) {
        const p =
          repuestos[
            Math.floor(r() * r() * repuestos.length * 1.3) % repuestos.length
          ];
        if (usados.has(p[0])) continue;
        usados.add(p[0]);
        items.push({
          producto: p[0],
          almacen: "ALM01",
          cantidad: String(1 + Math.floor(r() * 3)),
          precio: String(p[5]),
        });
      }
      await usar(i % 3 ? "vendedor" : "vendedor2");
      await db.query("select public.crear_venta_mostrador($1,null,$2)", [
        id,
        JSON.stringify(items),
      ]);
      if (m || i % 4) {
        const total = await uno(
          "select total::text as r from public.ventas_taller where id=$1",
          [id],
        );
        await usar("caja");
        await db.query("select public.registrar_cobro_taller($1,$2,$3,$4,$5)", [
          randomUUID(),
          id,
          total, // El efectivo de meses pasados ya salió de caja; solo queda el de hoy.
          medios[m ? 1 + Math.floor(r() * 3) : Math.floor(r() * 4)],
          "OP-" + (1000 + ventas.length),
        ]);
      }
      ventas.push([id, m, 1 + Math.floor(r() * 27), 9 + Math.floor(r() * 9)]);
    }
  }

  // Taller: cada vehículo llega hasta su estado.
  const visitas = [];
  for (const [
    cliente,
    documento,
    telefono,
    placa,
    marca,
    modelo,
    anio,
    color,
    km,
    motivo,
    meta,
  ] of vehiculos) {
    await usar("vendedor");
    const vehiculo = await uno(
      "select public.registrar_vehiculo($1)::text as r",
      [
        {
          cliente_id: "",
          nombre: cliente,
          documento,
          telefono,
          placa,
          marca,
          modelo,
          anio,
          color,
          kilometraje: km,
        },
      ],
    );
    const visita = await uno(
      "select public.ingresar_visita_ot($1)::text as r",
      [
        {
          vehiculo_id: vehiculo,
          kilometraje: km,
          combustible: "1/2",
          motivo_ingreso: motivo,
          problemas_reportados: motivo,
        },
      ],
    );
    visitas.push(visita);
    if (meta === "ingresado") continue;
    const ot = await uno(
      "select id::text as r from public.ordenes_trabajo where visita_id=$1",
      [visita],
    );
    await db.query("select public.asignar_mecanicos_ot($1,$2,$3)", [
      ot,
      [usuariosPrueba.mecanico],
      usuariosPrueba.mecanico,
    ]);
    await usar("mecanico");
    await db.query("select public.cambiar_estado_ot($1,'en_diagnostico',$2)", [
      ot,
      "Inicio de la revisión",
    ]);
    await db.query("select public.agregar_nota_ot($1,$2)", [
      ot,
      "Diagnóstico: " +
        motivo.toLowerCase() +
        ". Se recomienda el trabajo cotizado.",
    ]);
    if (meta === "diagnostico") continue;

    await usar("vendedor");
    const cotizacion = randomUUID();
    await db.query(
      "select public.crear_cotizacion($1,$2,null,null,7,'Al contado','90 días en mano de obra',$3)",
      [
        cotizacion,
        visita,
        JSON.stringify(
          trabajos[placa].map(([c, cantidad]) => ({
            producto_id: c,
            tipo: precio[c].tipo,
            descripcion: precio[c].nombre,
            unidad: precio[c].unidad,
            cantidad: String(cantidad),
            precio: precio[c].precio.toFixed(2),
            descuento: "0",
            afectacion: "gravado",
          })),
        ),
      ],
    );
    await db.query("select public.enviar_cotizacion($1)", [cotizacion]);
    if (meta === "cotizado") continue;
    await db.query("select public.aprobar_cotizacion($1,$2,'whatsapp')", [
      cotizacion,
      cliente,
    ]);
    if (meta === "aprobado") continue;
    await db.query("select public.completar_acta($1,'ingreso',$2)", [
      visita,
      acta(cliente, "ingreso"),
    ]);
    await db.query("select public.avanzar_visita($1)", [
      {
        id: visita,
        estado: "en_proceso",
        operador_id: usuariosPrueba.mecanico,
        instrucciones: "Ejecutar lo aprobado en la cotización",
        garantia_dias: 90,
      },
    ]);
    const tarea = await uno(
      "select public.agregar_tarea_ot($1,$2,$3,$4,$5)::text as r",
      [
        ot,
        precio[trabajos[placa][0][0]].nombre,
        null,
        usuariosPrueba.mecanico,
        60,
      ],
    );
    await usar("mecanico");
    if (meta === "en_proceso") continue;
    for (const { id, cantidad } of (
      await db.query(
        "select id::text, cantidad::text from public.reservas_stock_erp where cotizacion_id=$1",
        [cotizacion],
      )
    ).rows)
      await db.query(
        "select public.consumir_repuesto_ot($1,$2,$3,null,null,$4,null)",
        [randomUUID(), ot, id, String(Number(cantidad))],
      );
    await db.query("select public.iniciar_tarea_ot($1)", [tarea]);
    await db.query("select public.terminar_tarea_ot($1)", [tarea]);
    await db.query(
      "select public.cambiar_estado_ot($1,'control_calidad',null)",
      [ot],
    );
    await usar("vendedor");
    await db.query(aprobarCalidadSql, [visita]);
    if (meta === "listo") continue;
    const venta = await uno(
      "select public.convertir_cotizacion($1)::text as r",
      [cotizacion],
    );
    const total = await uno(
      "select total::text as r from public.ventas_taller where id=$1",
      [venta],
    );
    await usar("caja");
    await db.query(
      "select public.registrar_cobro_taller($1,$2,$3,'tarjeta','OP-9001')",
      [randomUUID(), venta, total],
    );
    await usar("vendedor");
    await db.query("select public.avanzar_visita($1)", [
      {
        id: visita,
        estado: "entregado",
        kilometraje: km + 4,
        ...acta(cliente, "salida"),
      },
    ]);
  }

  // Historia: mueve al pasado las ventas, sus cobros y las compras.
  await db.exec("reset role; set session_replication_role = replica");
  const cuando = (m, dia, hora) =>
    `(date_trunc('month', now() at time zone 'America/Lima') - interval '${m} months' + interval '${dia - 1} days ${hora} hours') at time zone 'America/Lima'`;
  for (const [id, m, dia, hora] of ventas) {
    const f = `least(${cuando(m, dia, hora)}, now())`;
    await db.query(
      `update public.ventas_taller set registrada=${f} where id=$1`,
      [id],
    );
    if (m)
      await db.query(
        `update public.ventas_taller_cobros set registrado=${f} where venta_id=$1`,
        [id],
      );
  }
  for (const [id, m] of compras)
    await db.query(
      `update public.compras_erp set creada_en=${cuando(m, 4, 9)}, recibida_en=${cuando(m, 8, 11)} where id=$1`,
      [id],
    );
  for (const [c, , , , , , stock] of repuestos)
    // Deja cada repuesto con el stock de la tabla, sin importar cuánto se vendió en la historia.
    await db.query(
      `update public.existencias set fisico = greatest(0, $2 - coalesce((select sum(ajuste_neto) from public.stock_operativo_saldos where producto_id=$1),0)) where producto_legacy_id=$1`,
      [c, stock],
    );
  await db.exec("set session_replication_role = origin");
}
