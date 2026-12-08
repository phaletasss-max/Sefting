/**
 * PT-11.5: el código de la aplicación (verificación en dos pasos, «aal2») se exige al
 * administrador y a quien la activó en su cuenta (`aalSiguiente` = «aal2»). La base aplica
 * la misma regla en `privado.rol_sistema()`.
 */
export function faltaCodigo(
  rol: string,
  aal: string | null | undefined,
  aalSiguiente: string | null | undefined,
) {
  return aal !== "aal2" && (rol === "admin" || aalSiguiente === "aal2");
}
