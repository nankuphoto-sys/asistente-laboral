/** Minúsculas, sin tildes ni signos, espacios simples. "Duración" -> "duracion". */
export function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** ¿Aparece la frase en el texto, ignorando tildes, mayúsculas, signos y saltos de línea? */
export function contieneFrase(texto: string, frase: string): boolean {
  const f = normalizar(frase);
  return f.length > 0 && ` ${normalizar(texto)} `.includes(` ${f} `);
}
