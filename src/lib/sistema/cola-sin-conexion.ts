import { z } from "zod";

/**
 * PT-30.2 · Operaciones del mecánico guardadas en el celular mientras no hay señal.
 * Se envían en orden con sincronizar_operacion_erp, que las aplica una sola vez con su hora real.
 */
export const operacionCola = z
  .strictObject({
    id: z.uuid(),
    usuario: z.uuid(),
    tipo: z.enum(["iniciar", "pausar", "terminar", "nota", "foto"]),
    tarea: z.uuid().nullable(),
    orden: z.uuid().nullable(),
    // Foto de avance: el vehículo para la ruta en Storage y, ya subida, su ruta.
    vehiculo: z.uuid().nullable().default(null),
    fotos: z
      .array(
        z.strictObject({
          tipo: z.literal("dano"),
          ruta: z
            .string()
            .regex(/^vehiculo\/[0-9a-f-]{36}\/foto-[0-9a-f-]{36}\.jpg$/),
        }),
      )
      .min(1)
      .max(5)
      .nullable()
      .default(null),
    texto: z.string().trim().min(2).max(500).nullable(),
    momento: z.iso.datetime({ offset: true }),
    descripcion: z.string().max(200),
  })
  .refine((o) =>
    o.tipo === "nota"
      ? !!o.orden && !!o.texto && !o.tarea && !o.vehiculo && !o.fotos
      : o.tipo === "foto"
        ? !!o.orden &&
          !!o.vehiculo &&
          !o.tarea &&
          !o.texto &&
          (o.fotos ?? []).every((f) =>
            f.ruta.startsWith(`vehiculo/${o.vehiculo}/`),
          )
        : !!o.tarea && !o.texto && !o.vehiculo && !o.fotos,
  );
export type OperacionCola = z.infer<typeof operacionCola>;

export const resultadoOperacion = z.strictObject({
  resultado: z.enum(["aplicada", "repetida", "conflicto"]),
  mensaje: z.string().nullable(),
});

/** Máximo de operaciones por envío; el resto sale en el siguiente. */
export const loteCola = 50;

export function nuevaOperacion(
  datos: Omit<OperacionCola, "id" | "momento" | "vehiculo" | "fotos"> &
    Partial<Pick<OperacionCola, "vehiculo" | "fotos">>,
  ahora = new Date(),
  id: string = crypto.randomUUID(),
): OperacionCola {
  return operacionCola.parse({ ...datos, id, momento: ahora.toISOString() });
}

/** Orden de envío: por hora de la operación (y por id si coinciden). */
export function ordenCola(ops: OperacionCola[]) {
  return [...ops].sort(
    (a, b) => a.momento.localeCompare(b.momento) || a.id.localeCompare(b.id),
  );
}

// ---------------------------------------------------------------- IndexedDB (solo navegador)
const base = "sefting-cola";
const almacen = "operaciones";
export const eventoCola = "sefting-cola";

function abrir(): Promise<IDBDatabase> {
  return new Promise((ok, falla) => {
    const r = indexedDB.open(base, 1);
    r.onupgradeneeded = () =>
      r.result.createObjectStore(almacen, { keyPath: "id" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => falla(r.error);
  });
}

async function transaccion<T>(
  modo: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const db = await abrir();
  try {
    return await new Promise<T | undefined>((ok, falla) => {
      const tx = db.transaction(almacen, modo);
      const req = fn(tx.objectStore(almacen));
      tx.oncomplete = () => ok(req ? req.result : undefined);
      tx.onerror = () => falla(tx.error);
      tx.onabort = () => falla(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Guarda la operación; la foto (ya reducida) va aparte en el mismo registro. */
export async function encolar(op: OperacionCola, archivo?: Blob) {
  await transaccion("readwrite", (s) =>
    s.put({ ...operacionCola.parse(op), archivo: archivo ?? null }),
  );
  window.dispatchEvent(new Event(eventoCola));
}

/** Foto guardada de una operación pendiente. */
export async function archivoDe(id: string) {
  const r = await transaccion<{ archivo?: Blob | null } | undefined>(
    "readonly",
    (s) => s.get(id),
  );
  return r?.archivo ?? null;
}

/** La foto ya se subió: se guarda su ruta y se libera el archivo del celular. */
export async function marcarSubida(op: OperacionCola, ruta: string) {
  const lista = operacionCola.parse({
    ...op,
    fotos: [{ tipo: "dano", ruta }],
  });
  await transaccion("readwrite", (s) => s.put({ ...lista, archivo: null }));
  return lista;
}

/** Operaciones pendientes del usuario, en orden de envío (las inválidas se descartan). */
export async function pendientes(usuario: string) {
  const todas =
    (await transaccion<unknown[]>("readonly", (s) => s.getAll())) ?? [];
  return ordenCola(
    todas
      .map((x) => {
        const { archivo: _archivo, ...op } = (x ?? {}) as Record<
          string,
          unknown
        >;
        void _archivo;
        return operacionCola.safeParse(op);
      })
      .flatMap((r) =>
        r.success && r.data.usuario === usuario ? [r.data] : [],
      ),
  );
}

export async function quitar(ids: string[]) {
  if (!ids.length) return;
  await transaccion("readwrite", (s) => {
    for (const id of ids) s.delete(id);
  });
  window.dispatchEvent(new Event(eventoCola));
}

/** Sin señal: el navegador lo dice, o el envío al servidor falló por la red. */
export function sinSenal() {
  return typeof navigator !== "undefined" && !navigator.onLine;
}
