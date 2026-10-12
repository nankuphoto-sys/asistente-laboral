import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Descarga el Código Sustantivo del Trabajo desde la Secretaría del Senado (texto público),
 * página por página, hasta que una deja de existir. Guarda el HTML en fuentes/html/ en UTF-8.
 */
const BASE = "http://www.secretariasenado.gov.co/senado/basedoc/codigo_sustantivo_trabajo";
const DESTINO = join("fuentes", "html");

await mkdir(DESTINO, { recursive: true });
const decodificador = new TextDecoder("iso-8859-1"); // el sitio publica en Latin-1

const paginas = ["", ...Array.from({ length: 60 }, (_, i) => `_pr${String(i + 1).padStart(3, "0")}`)];
for (const sufijo of paginas) {
  const url = `${BASE}${sufijo}.html`;
  const respuesta = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (asistente-laboral)" } });
  if (!respuesta.ok) {
    console.log(`Fin: ${url} respondió ${respuesta.status}`);
    break;
  }
  const html = decodificador.decode(await respuesta.arrayBuffer());
  const archivo = join(DESTINO, `cst${sufijo || "_indice"}.html`);
  await writeFile(archivo, html, "utf8");
  console.log(`${archivo}  ${html.length} caracteres`);
  await new Promise((r) => setTimeout(r, 800)); // sin apurar al servidor del Senado
}
