import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

// El plan Hobby de Vercel solo admite crons diarios: uno más frecuente hace fallar el despliegue.
test("crons de Vercel: rutas existentes, protegidas y una vez al día", () => {
  const config = JSON.parse(readFileSync("vercel.json", "utf8")) as {
    crons?: { path: string; schedule: string }[];
  };
  assert.ok(config.crons?.length);
  for (const { path, schedule } of config.crons!) {
    assert.match(path, /^\/api\/cron\/[a-z-]+$/);
    const ruta = `src/app${path}/route.ts`;
    assert.ok(existsSync(ruta), ruta);
    assert.match(
      readFileSync(ruta, "utf8"),
      /autorizadoCron\(/,
      `${ruta} exige CRON_SECRET`,
    );
    const [minuto, hora, ...resto] = schedule.split(" ");
    assert.match(minuto, /^\d{1,2}$/);
    assert.match(hora, /^\d{1,2}$/);
    assert.deepEqual(resto, ["*", "*", "*"]);
  }
});
