import { randomInt } from "node:crypto";

// Sin caracteres que se confunden al dictar o leer: l, o, I, O, 0 y 1.
const minusculas = "abcdefghijkmnpqrstuvwxyz";
const mayusculas = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const digitos = "23456789";
const alfabeto = minusculas + mayusculas + digitos;

/**
 * PT-11.5: contraseña temporal que el administrador entrega en persona, por ejemplo
 * «Hq7m-Rt4k-Wx9p-Bn3c». 19 caracteres con minúsculas, mayúsculas, dígitos y guiones
 * (unos 93 bits al azar). Al entrar, el sistema obliga a cambiarla.
 */
export function contrasenaTemporal() {
  for (;;) {
    const clave = Array.from({ length: 4 }, () =>
      Array.from(
        { length: 4 },
        () => alfabeto[randomInt(alfabeto.length)],
      ).join(""),
    ).join("-");
    if (/[a-z]/.test(clave) && /[A-Z]/.test(clave) && /[2-9]/.test(clave))
      return clave;
  }
}
