// PT-30.1 · Genera los íconos de la app instalable del panel (public/sistema/icono-*.png)
// a partir del logo de public/media/sefting-og.webp. Reproducible: node scripts/iconos-pwa.mjs
import sharp from "sharp";

const origen = "public/media/sefting-og.webp";
// Recorte cuadrado del panel claro con el logo (la imagen es 1200 × 630).
const recorte = { left: 312, top: 27, width: 576, height: 576 };
const fondo = await sharp(origen)
  .extract({
    left: recorte.left + 8,
    top: recorte.top + 8,
    width: 1,
    height: 1,
  })
  .raw()
  .toBuffer();
const color = { r: fondo[0], g: fondo[1], b: fondo[2], alpha: 1 };
const logo = (lado) =>
  sharp(origen)
    .extract(recorte)
    .resize(lado, lado, { kernel: "lanczos3" })
    .png()
    .toBuffer();

for (const lado of [192, 512])
  await sharp(await logo(lado))
    .png({ compressionLevel: 9 })
    .toFile(`public/sistema/icono-${lado}.png`);
// Maskable: el logo ocupa el 72 % para quedar dentro de la zona segura del recorte circular.
const interior = Math.round(512 * 0.72);
await sharp({
  create: { width: 512, height: 512, channels: 4, background: color },
})
  .composite([{ input: await logo(interior), gravity: "center" }])
  .png({ compressionLevel: 9 })
  .toFile("public/sistema/icono-maskable-512.png");
console.log(
  "íconos listos; fondo",
  `#${[color.r, color.g, color.b].map((n) => n.toString(16).padStart(2, "0")).join("")}`,
);
