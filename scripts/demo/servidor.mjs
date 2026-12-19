// Servidor local de demostración: responde como Supabase (Auth, PostgREST y Storage) sobre una
// base PGlite en memoria con todas las migraciones y datos ficticios (scripts/demo/datos.mjs).
// Solo escucha en 127.0.0.1 y nunca se conecta a producción. Al cerrarlo se pierde todo.
// Cubre la parte de PostgREST que usa el panel, no toda su API.
//
// Uso:  node --experimental-strip-types scripts/demo/servidor.mjs
// Luego, en otra terminal, el panel con NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { baseErp, usuariosPrueba } from "../erp-prueba-fixture.ts";
import { poblar } from "./datos.mjs";

const PUERTO = Number(process.env.DEMO_PUERTO || 54321);
// Contraseña de la base local en memoria: no abre ninguna cuenta real.
const CLAVE = process.env.DEMO_CLAVE || "demo-sefting-local";
const cuentas = Object.fromEntries(
  Object.entries(usuariosPrueba).map(([u, id]) => [`${u}@demo.test`, id]),
);

const { db, usar } = await baseErp();
await poblar(db, usar);
await db.exec(`reset role;
  -- Como en Supabase: el rol de servicio escribe en el almacenamiento.
  grant select, insert, update, delete on storage.objects to service_role;
  alter table auth.users add column email text, add column last_sign_in_at timestamptz;`);
for (const [correo, sub] of Object.entries(cuentas))
  await db.query("update auth.users set email=$2 where id=$1", [sub, correo]);
// Cuentas creadas durante la demo: entran sin código (aal1), como una cuenta nueva real.
const nuevas = new Map();

const id = (s) => '"' + String(s).replaceAll('"', '""') + '"';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function sesion(sub) {
  const ahora = Math.floor(Date.now() / 1000);
  // La demo local entrega la sesión ya verificada (aal2): no hay aplicación de códigos.
  const claims = {
    sub,
    role: "authenticated",
    aud: "authenticated",
    aal: nuevas.has(sub) ? "aal1" : "aal2",
    session_id: randomUUID(),
    iat: ahora,
    exp: ahora + 86400,
    amr: [{ method: "password", timestamp: ahora }],
  };
  return {
    access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64(claims)}.${b64("demo")}`,
    token_type: "bearer",
    expires_in: 86400,
    expires_at: ahora + 86400,
    refresh_token: sub,
    user: usuario(sub),
  };
}
const usuario = (sub) => ({
  id: sub,
  aud: "authenticated",
  role: "authenticated",
  email: Object.keys(cuentas).find((c) => cuentas[c] === sub) ?? "",
  factors: [],
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
});
function leerToken(req) {
  try {
    const t = (req.headers.authorization || "").replace(/^Bearer /, "");
    return JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString());
  } catch {
    return null;
  }
}

// ---- Catálogo ------------------------------------------------------------------------------
const funciones = {};
for (const f of (
  await db.query(`select p.proname n, p.proretset s, t.typtype k, t.typname r,
    coalesce(p.proargnames,'{}') a, p.pronargs c,
    array(select format_type(x,null) from unnest(p.proargtypes) with ordinality u(x,o) order by o) t
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_type t on t.oid=p.prorettype
    where n.nspname='public'`)
).rows)
  (funciones[f.n] ??= []).push(f);
const relaciones = (
  await db.query(`select c.conrelid::regclass::text o, c.confrelid::regclass::text d,
    (select attname from pg_attribute where attrelid=c.conrelid and attnum=c.conkey[1]) oc,
    (select attname from pg_attribute where attrelid=c.confrelid and attnum=c.confkey[1]) dc
    from pg_constraint c where c.contype='f' and array_length(c.conkey,1)=1`)
).rows.map((r) => ({
  ...r,
  o: r.o.replace("public.", ""),
  d: r.d.replace("public.", ""),
}));

// ---- Consulta estilo PostgREST --------------------------------------------------------------
function partir(texto) {
  const partes = [];
  let nivel = 0,
    actual = "",
    comillas = false;
  for (const c of texto) {
    if (c === '"') comillas = !comillas;
    if (!comillas && c === "(") nivel++;
    if (!comillas && c === ")") nivel--;
    if (c === "," && !nivel && !comillas) {
      partes.push(actual);
      actual = "";
    } else actual += c;
  }
  if (actual) partes.push(actual);
  return partes.map((p) => p.trim());
}
const operadores = {
  eq: "=",
  neq: "<>",
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
  like: "like",
  ilike: "ilike",
};
function condicion(columna, expresion, params) {
  let negar = false;
  if (expresion.startsWith("not.")) {
    negar = true;
    expresion = expresion.slice(4);
  }
  const punto = expresion.indexOf(".");
  const op = expresion.slice(0, punto);
  let valor = expresion.slice(punto + 1);
  if (/^".*"$/.test(valor)) valor = valor.slice(1, -1);
  let sql;
  if (op === "is") {
    if (!["null", "true", "false"].includes(valor)) throw new Error("is");
    sql = `${columna} is ${valor}`;
  } else if (op === "in") {
    const lista = partir(valor.slice(1, -1)).map((v) =>
      v.replace(/^"|"$/g, ""),
    );
    sql = lista.length
      ? `${columna}::text in (${lista.map((v) => "$" + params.push(v)).join(",")})`
      : "false";
  } else if (op === "cs") {
    sql = `${columna} @> $${params.push(valor)}`;
  } else if (op.includes("like")) {
    sql = `${columna}::text ${operadores[op]} $${params.push(valor.replaceAll("*", "%"))}`;
  } else if (operadores[op]) {
    sql = `${columna} ${operadores[op]} $${params.push(valor)}`;
  } else throw new Error("Operador no disponible en la demo: " + op);
  return negar ? `not (${sql})` : sql;
}
function grupo(alias, texto, union, params) {
  return (
    "(" +
    partir(texto)
      .map((p) => {
        const anidado = p.match(/^(and|or)\((.*)\)$/s);
        if (anidado) return grupo(alias, anidado[2], anidado[1], params);
        const punto = p.indexOf(".");
        return condicion(
          `${alias}.${id(p.slice(0, punto))}`,
          p.slice(punto + 1),
          params,
        );
      })
      .join(` ${union} `) +
    ")"
  );
}
let contador = 0;
function consulta(fuente, tabla, seleccion, filtros, params) {
  const a = "t" + ++contador;
  const columnas = [];
  const donde = [];
  for (const parte of partir(seleccion || "*")) {
    const anidada = parte.match(
      /^(?:([\w]+):)?([\w]+)(?:!([\w]+))?(?:!([\w]+))?\((.*)\)$/s,
    );
    if (anidada) {
      const [, alias, destino, m1, m2, interior] = anidada;
      const nombre = alias || destino;
      const propios = filtros
        .filter(
          ([k]) => k.startsWith(nombre + ".") || k.startsWith(destino + "."),
        )
        .map(([k, v]) => [k.slice(k.indexOf(".") + 1), v]);
      const pista = [m1, m2].find((m) => m && m !== "inner" && m !== "left");
      const hacia = relaciones.find(
        (r) =>
          r.o === tabla && r.d === destino && (!pista || pista.includes(r.oc)),
      );
      const desde =
        !hacia && relaciones.find((r) => r.o === destino && r.d === tabla);
      if (!hacia && !desde)
        throw new Error(`Sin relación ${tabla} → ${destino}`);
      const sub = consulta(
        "public." + id(destino),
        destino,
        interior,
        propios,
        params,
      );
      const enlace = hacia
        ? `${sub.a}.${id(hacia.dc)} = ${a}.${id(hacia.oc)}`
        : `${sub.a}.${id(desde.oc)} = ${a}.${id(desde.dc)}`;
      const cuerpo = `select ${sub.lista} from ${sub.desde} where ${enlace}${sub.donde ? " and " + sub.donde : ""}${sub.cola}`;
      columnas.push(
        hacia
          ? `(select to_json(x) from (${cuerpo} limit 1) x) as ${id(nombre)}`
          : `(select coalesce(json_agg(x),'[]') from (${cuerpo}) x) as ${id(nombre)}`,
      );
      if (m1 === "inner" || m2 === "inner") donde.push(`exists (${cuerpo})`);
    } else if (parte === "*") columnas.push(a + ".*");
    else {
      const m = parte.match(/^(?:([\w]+):)?([\w]+)(?:::([\w]+))?$/);
      if (!m) throw new Error("Columna no disponible en la demo: " + parte);
      columnas.push(
        `${a}.${id(m[2])}${m[3] ? "::" + id(m[3]) : ""} as ${id(m[1] || m[2])}`,
      );
    }
  }
  let orden = "";
  for (const [k, v] of filtros) {
    if (["select", "limit", "offset", "on_conflict", "columns"].includes(k))
      continue;
    if (k === "order") {
      orden =
        " order by " +
        v
          .split(",")
          .map((o) => {
            const [c, ...m] = o.split(".");
            return `${a}.${id(c)} ${m.includes("desc") ? "desc" : "asc"}${m.includes("nullslast") ? " nulls last" : m.includes("nullsfirst") ? " nulls first" : ""}`;
          })
          .join(", ");
    } else if (k === "or" || k === "and")
      donde.push(grupo(a, v.slice(1, -1), k, params));
    else if (!k.includes("."))
      donde.push(condicion(`${a}.${id(k)}`, v, params));
  }
  const entero = (k) => {
    const v = filtros.find(([n]) => n === k)?.[1];
    return v && /^\d+$/.test(v) ? ` ${k} ${v}` : "";
  };
  return {
    a,
    lista: columnas.join(", "),
    desde: `${fuente} ${a}`,
    donde: donde.join(" and "),
    cola: orden + entero("limit") + entero("offset"),
  };
}
async function ejecutarConsulta(tx, fuente, tabla, filtros, params, contar) {
  const seleccion = filtros.find(([k]) => k === "select")?.[1];
  const q = consulta(fuente, tabla, seleccion, filtros, params);
  const base = `from ${q.desde}${q.donde ? " where " + q.donde : ""}`;
  const { rows } = await tx.query(
    `select coalesce(json_agg(x),'[]')::text j, count(*)::int n from (select ${q.lista} ${base}${q.cola}) x`,
    params,
  );
  let total = null;
  if (contar)
    total = (
      await tx.query(
        `select count(*)::int n from (select ${q.lista} ${base}) x`,
        params,
      )
    ).rows[0].n;
  return { json: rows[0].j, n: rows[0].n, total };
}

// ---- HTTP -----------------------------------------------------------------------------------
const archivos = new Map();
async function cuerpo(req) {
  const partes = [];
  for await (const p of req) partes.push(p);
  return Buffer.concat(partes);
}
async function conRol(claims, token, fn) {
  const rol =
    token === "demo-servicio"
      ? "service_role"
      : claims?.sub
        ? "authenticated"
        : "anon";
  return db.transaction(async (tx) => {
    await tx.query(
      "select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
      [claims?.sub ?? "", JSON.stringify(claims ?? {})],
    );
    await tx.exec(`set local role ${rol}`);
    return fn(tx);
  });
}
async function atender(req, res) {
  const url = new URL(req.url, "http://demo");
  const ruta = url.pathname;
  const datos = await cuerpo(req);
  const responder = (estado, valor, cabeceras = {}) => {
    res.writeHead(estado, {
      "content-type": "application/json",
      ...cabeceras,
    });
    res.end(
      valor === undefined
        ? undefined
        : typeof valor === "string" || Buffer.isBuffer(valor)
          ? valor
          : JSON.stringify(valor),
    );
  };
  const claims = leerToken(req);
  const token = (req.headers.authorization || "").replace(/^Bearer /, "");

  if (ruta === "/auth/v1/token") {
    const c = JSON.parse(datos.toString() || "{}");
    const sub =
      url.searchParams.get("grant_type") === "refresh_token"
        ? Object.values(cuentas).find((x) => x === c.refresh_token)
        : cuentas[c.email] &&
          c.password === (nuevas.get(cuentas[c.email]) ?? CLAVE) &&
          cuentas[c.email];
    return sub
      ? responder(200, sesion(sub))
      : responder(400, {
          error_code: "invalid_credentials",
          msg: "Invalid login credentials",
        });
  }
  if (ruta === "/auth/v1/user")
    return claims?.sub
      ? responder(200, usuario(claims.sub))
      : responder(401, { msg: "Sin sesión" });
  if (ruta === "/auth/v1/logout") return responder(204);
  if (ruta.startsWith("/auth/v1/admin/users") && token === "demo-servicio") {
    const sub = ruta.split("/")[5];
    if (ruta.endsWith("/factors")) return responder(200, []);
    const c = JSON.parse(datos.toString() || "{}");
    if (req.method === "POST") {
      if (cuentas[c.email])
        return responder(422, { error_code: "email_exists", msg: "already" });
      const nuevo = randomUUID();
      await db.query("insert into auth.users (id,email) values ($1,$2)", [
        nuevo,
        c.email,
      ]);
      cuentas[c.email] = nuevo;
      nuevas.set(nuevo, c.password);
      return responder(200, usuario(nuevo));
    }
    if (req.method === "PUT") {
      nuevas.set(sub, c.password);
      return responder(200, usuario(sub));
    }
    if (req.method === "DELETE") {
      await db.query("delete from auth.users where id=$1", [sub]);
      for (const k in cuentas) if (cuentas[k] === sub) delete cuentas[k];
      return responder(200, {});
    }
  }
  if (ruta.startsWith("/auth/v1/"))
    return responder(404, { msg: "No disponible en la demo" });

  if (ruta.startsWith("/storage/v1/object/list/")) {
    const bucket = ruta.slice("/storage/v1/object/list/".length);
    const { prefix = "" } = JSON.parse(datos.toString() || "{}");
    const base = prefix ? prefix.replace(/\/$/, "") + "/" : "";
    const r = await conRol(claims, token, (tx) =>
      tx.query("select name from storage.objects where bucket_id = $1", [
        bucket,
      ]),
    );
    return responder(
      200,
      JSON.stringify(
        r.rows
          .filter((o) => o.name.startsWith(base))
          .map((o) => ({ name: o.name.slice(base.length) })),
      ),
    );
  }
  if (ruta.startsWith("/storage/v1/object/")) {
    const clave = ruta
      .replace("/storage/v1/object/", "")
      .replace(/^(authenticated|public)\//, "");
    if (req.method === "GET") {
      const a = archivos.get(clave);
      return a
        ? responder(200, a.datos, { "content-type": a.tipo })
        : responder(404, { statusCode: "404", error: "not_found" });
    }
    const [bucket, ...resto] = clave.split("/");
    const tipo = req.headers["content-type"] || "application/octet-stream";
    await conRol(claims, token, (tx) =>
      tx.query(
        "insert into storage.objects (bucket_id,name,owner,metadata) values ($1,$2,$3,$4)",
        [
          bucket,
          resto.join("/"),
          claims?.sub ?? null,
          JSON.stringify({ size: datos.length, mimetype: tipo }),
        ],
      ),
    );
    archivos.set(clave, { datos, tipo });
    return responder(200, { Key: clave });
  }

  if (!ruta.startsWith("/rest/v1/")) return responder(404, { msg: "Ruta" });
  const recurso = ruta.slice("/rest/v1/".length);
  const filtros = [...url.searchParams.entries()];
  const contar = /count=exact/.test(req.headers.prefer || "");
  const objeto = /vnd\.pgrst\.object/.test(req.headers.accept || "");
  const lista = ({ json, n, total }) => {
    const desde = Number(url.searchParams.get("offset") || 0);
    const cab = {
      "content-range": `${n ? `${desde}-${desde + n - 1}` : "*"}/${total ?? "*"}`,
    };
    if (!objeto) return responder(200, json, cab);
    if (n !== 1)
      return responder(406, {
        code: "PGRST116",
        message: "JSON object requested, multiple (or no) rows returned",
        details: `The result contains ${n} rows`,
      });
    return responder(200, JSON.stringify(JSON.parse(json)[0]), cab);
  };

  if (recurso.startsWith("rpc/")) {
    const nombre = recurso.slice(4);
    const args =
      req.method === "GET"
        ? Object.fromEntries(filtros)
        : JSON.parse(datos.toString() || "{}");
    const claves = Object.keys(args);
    const f = (funciones[nombre] ?? [])
      .filter((x) => claves.every((k) => x.a.slice(0, x.c).includes(k)))
      .sort((x, y) => x.c - y.c)[0];
    if (!f)
      return responder(404, {
        code: "PGRST202",
        message: "Función no encontrada: " + nombre,
      });
    const params = [JSON.stringify(args)];
    const tipos = claves.map((k) => `${id(k)} ${f.t[f.a.indexOf(k)]}`);
    const valores = claves.map(
      (k) =>
        `${id(k)} => (select a.${id(k)} from json_to_record($1::json) as a(${tipos.join(",")}))`,
    );
    const llamada = `public.${id(nombre)}(${valores.join(", ")})`;
    const sinArgs = claves.length ? "" : " where $1::text is not null";
    const salida = await conRol(claims, token, async (tx) => {
      if (f.s && (f.k === "c" || f.r === "record"))
        return lista.bind(
          null,
          await ejecutarConsulta(
            tx,
            llamada,
            nombre,
            req.method === "GET" ? [] : filtros,
            claves.length ? params : [],
            contar,
          ),
        );
      const sql = f.s
        ? `select coalesce(json_agg(v),'[]')::text j from ${llamada} v${sinArgs}`
        : f.k === "c" || f.r === "record"
          ? `select to_json(v)::text j from ${llamada} v${sinArgs}`
          : f.r === "void"
            ? `select 'null' j from (select ${llamada}${sinArgs}) v`
            : `select to_json(${llamada})::text j${sinArgs}`;
      const j = (await tx.query(sql, params)).rows[0]?.j ?? "null";
      return () => responder(200, j);
    });
    return salida();
  }

  const tabla = recurso;
  if (!/^\w+$/.test(tabla)) return responder(404, { message: "Tabla" });
  if (req.method === "GET" || req.method === "HEAD") {
    const r = await conRol(claims, token, (tx) =>
      ejecutarConsulta(tx, "public." + id(tabla), tabla, filtros, [], contar),
    );
    return lista(r);
  }
  const filas = [JSON.parse(datos.toString() || "{}")].flat();
  await conRol(claims, token, async (tx) => {
    for (const fila of filas) {
      const cols = Object.keys(fila);
      const json = [JSON.stringify(fila)];
      const nombres = cols.map(id).join(",");
      if (req.method === "PATCH") {
        const donde = filtros
          .filter(([k]) => !["select", "columns"].includes(k))
          .map(([k, v]) => condicion(`t.${id(k)}`, v, json));
        if (!donde.length) throw new Error("UPDATE sin filtro");
        await tx.query(
          `update public.${id(tabla)} t set (${nombres}) = (select ${nombres} from json_populate_record(null::public.${id(tabla)}, $1::json)) where ${donde.join(" and ")}`,
          json,
        );
      } else if (req.method === "POST") {
        const conflicto = url.searchParams.get("on_conflict");
        await tx.query(
          `insert into public.${id(tabla)} (${nombres}) select ${nombres} from json_populate_record(null::public.${id(tabla)}, $1::json)` +
            (conflicto
              ? ` on conflict (${conflicto.split(",").map(id).join(",")}) do update set ${cols.map((c) => `${id(c)}=excluded.${id(c)}`).join(",")}`
              : ""),
          json,
        );
      } else throw new Error("Método no disponible en la demo");
    }
  });
  return responder(req.method === "POST" ? 201 : 204);
}

createServer((req, res) =>
  atender(req, res).catch((e) => {
    console.error(
      `[demo] ${req.method} ${req.url}\n  ${e.code ?? ""} ${e.message}`,
    );
    res.writeHead(e.code === "42501" ? 403 : 400, {
      "content-type": "application/json",
    });
    res.end(
      JSON.stringify({
        code: e.code ?? "DEMO",
        message: e.message,
        details: e.detail ?? null,
        hint: e.hint ?? null,
      }),
    );
  }),
).listen(PUERTO, "127.0.0.1", () =>
  console.log(`Demo lista en http://127.0.0.1:${PUERTO}`),
);
