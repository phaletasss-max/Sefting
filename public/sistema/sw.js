// PT-30.1 · Service worker de la app del mecánico (alcance /sistema/).
//   · Solo lo registra el panel cuando la sesión es de un mecánico; con otro rol se desinstala.
//   · Guarda los archivos estáticos de Next (/_next/static, con nombre versionado) y la última
//     copia de «Mis órdenes» (/sistema/taller) para verla sin señal. Nada más: ni otras páginas,
//     ni acciones (POST), ni documentos PDF.
//   · Lo guardado se borra al pasar por el inicio de sesión (cerrar sesión o sesión vencida).
const VERSION = "v1";
const ESTATICOS = "sefting-estaticos-" + VERSION;
const PAGINAS = "sefting-paginas-" + VERSION;
const SIN_CONEXION = "/sistema/sin-conexion.html";
const MAX_ESTATICOS = 200;

const reglas = {
  /** Página que se guarda para verla sin señal: la lista de órdenes del mecánico, sin filtros. */
  paginaCacheable(url) {
    return (
      url.origin === self.location.origin &&
      url.pathname === "/sistema/taller" &&
      url.search === ""
    );
  },
  estatico(url) {
    return (
      url.origin === self.location.origin &&
      url.pathname.startsWith("/_next/static/")
    );
  },
  /** Pasar por el inicio de sesión borra las páginas guardadas. */
  limpia(url) {
    return (
      url.origin === self.location.origin &&
      (url.pathname === "/sistema/login" ||
        url.pathname.startsWith("/sistema/login/"))
    );
  },
};
self.SeftingSW = reglas;

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(ESTATICOS)
      .then((c) => c.addAll([SIN_CONEXION, "/sistema/icono-192.png"]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((ks) =>
        Promise.all(
          ks
            .filter(
              (k) =>
                k.startsWith("sefting-") && k !== ESTATICOS && k !== PAGINAS,
            )
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (e) => {
  if (e.data === "limpiar") e.waitUntil(caches.delete(PAGINAS));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (reglas.estatico(url)) {
    e.respondWith(primeroGuardado(req));
    return;
  }
  if (req.mode !== "navigate") return;
  if (reglas.limpia(url)) {
    e.waitUntil(caches.delete(PAGINAS));
    return;
  }
  e.respondWith(navegar(req, url));
});

async function primeroGuardado(req) {
  const c = await caches.open(ESTATICOS);
  const guardado = await c.match(req);
  if (guardado) return guardado;
  const r = await fetch(req);
  if (r.ok && r.type === "basic") {
    await c.put(req, r.clone());
    const claves = await c.keys();
    for (const vieja of claves.slice(
      0,
      Math.max(0, claves.length - MAX_ESTATICOS),
    ))
      await c.delete(vieja);
  }
  return r;
}

async function navegar(req, url) {
  const cacheable = reglas.paginaCacheable(url);
  try {
    const r = await fetch(req);
    if (cacheable) {
      const c = await caches.open(PAGINAS);
      if (r.ok && !r.redirected && r.type === "basic")
        await c.put(url.pathname, r.clone());
      else await c.delete(url.pathname);
    }
    return r;
  } catch {
    if (cacheable) {
      const guardada = await (await caches.open(PAGINAS)).match(url.pathname);
      if (guardada) return guardada;
    }
    return (await caches.match(SIN_CONEXION)) || Response.error();
  }
}
