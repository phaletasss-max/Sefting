// Aplica en la base de Supabase todo el SQL pendiente, en orden y de forma reanudable:
//   1. supabase/reconciliar-linea-abandonada.sql (una sola vez)
//   2. los paquetes supabase/aplicar-produccion-*.sql en el orden de
//      scripts/sql-produccion-integracion.test.ts
// Cada archivo corre en su propia transacción; si uno falla, se detiene sin aplicar los siguientes.
// Los paquetes ya aplicados se saltan (su guarda responde «Estas migraciones ya se aplicaron»).
//
// Uso (PowerShell), con un token personal de https://supabase.com/dashboard/account/tokens:
//   $env:SUPABASE_ACCESS_TOKEN = "sbp_..."
//   node scripts/aplicar-sql-pendiente.mjs            # aplica
//   node scripts/aplicar-sql-pendiente.mjs --revisar  # solo muestra el diagnóstico
// El token no se guarda ni se imprime. Revócalo al terminar si no lo vas a reutilizar.
import { readFileSync } from "node:fs";

const PROYECTO = process.env.SUPABASE_PROJECT_REF || "gbbresklybitqiirzrdn";
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token) {
  console.error("Falta SUPABASE_ACCESS_TOKEN.");
  process.exit(1);
}
const raiz = new URL("../supabase/", import.meta.url);
const leer = (nombre) => readFileSync(new URL(nombre, raiz), "utf8");

async function ejecutar(sql) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${PROYECTO}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: sql }),
  });
  const texto = await r.text();
  if (!r.ok) throw new Error(texto);
  return JSON.parse(texto || "[]");
}

async function diagnostico() {
  const filas = await ejecutar(leer("diagnostico-migraciones.sql"));
  const pendientes = filas.filter((f) => !f.aplicada).map((f) => f.migracion);
  console.log(`Diagnóstico: ${filas.length - pendientes.length}/${filas.length} migraciones aplicadas.`);
  if (pendientes.length) console.log("Pendientes:\n  " + pendientes.join("\n  "));
  return pendientes;
}

if (process.argv.includes("--revisar")) {
  await diagnostico();
  process.exit(0);
}

const cadena = readFileSync(new URL("./sql-produccion-integracion.test.ts", import.meta.url), "utf8");
const paquetes = [
  "actas-danos", "cotizaciones-erp", "cotizaciones-estados", "cotizaciones-pantalla", "cotizacion-visita",
  ...[...cadena.matchAll(/\{ nombre: "([^"]+)", hasta: "\d{14}" \}/g)].map((m) => m[1]),
];

const [{ reconciliada }] = await ejecutar(
  "select to_regnamespace('archivo_codex') is not null or to_regclass('public.materiales_orden') is null as reconciliada",
);
if (reconciliada) console.log("· Reconciliación de la línea abandonada: ya aplicada.");
else {
  process.stdout.write("· Reconciliación de la línea abandonada… ");
  await ejecutar(leer("reconciliar-linea-abandonada.sql"));
  console.log("aplicada.");
}

for (const [i, p] of paquetes.entries()) {
  const etiqueta = `· [${String(i + 1).padStart(2)}/${paquetes.length}] ${p}`;
  try {
    await ejecutar(leer(`aplicar-produccion-${p}.sql`));
    console.log(`${etiqueta}: aplicado.`);
  } catch (e) {
    if (/Estas migraciones ya se aplicaron/.test(e.message)) {
      console.log(`${etiqueta}: ya estaba aplicado.`);
      continue;
    }
    console.error(`${etiqueta}: FALLÓ. No se aplicó nada de este paquete ni de los siguientes.\n${e.message}`);
    process.exit(1);
  }
}
const pendientes = await diagnostico();
process.exit(pendientes.length ? 1 : 0);
