/**
 * PT-11.5: el código de la aplicación (verificación en dos pasos, «aal2») se exige al
 * administrador, a quien la activó en su cuenta (`aalSiguiente` = «aal2») y a quien el
 * administrador principal se la exige (PT-11.7). La base aplica la misma regla en
 * `privado.rol_sistema()`.
 */
export function faltaCodigo(
  rol: string,
  aal: string | null | undefined,
  aalSiguiente: string | null | undefined,
  exigida = false,
) {
  return (
    aal !== "aal2" && (rol === "admin" || exigida || aalSiguiente === "aal2")
  );
}
