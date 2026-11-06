import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Descarga el Código Sustantivo del Trabajo desde la Secretaría del Senado (texto público),
 * página por página, hasta que una deja de existir (404). Guarda el HTML en fuentes/html/ en UTF-8.
 *
 * Cualquier otro error (500, 429, red caída) detiene la descarga con un mensaje de error: un 404 es el final
 * normal; lo demás sería un corpus incompleto presentado como completo.
 *
 * Integridad: al momento de escribir esto el sitio del Senado NO responde por HTTPS, así que el texto viaja
 * sin cifrar y podría ser alterado en el camino. Por eso (1) se puede apuntar a otra base con SENADO_BASE
 * (p. ej. https://... si algún día la publican), y (2) se guarda fuentes/html/SHA256SUMS: si descargas de nuevo,
 * compara las huellas o revisa el cambio en datos/articulos.json con git diff antes de reindexar.
 */
const BASE = process.env.SENADO_BASE ?? "http://www.secretariasenado.gov.co/senado/basedoc/codigo_sustantivo_trabajo";
const DESTINO = join("fuentes", "html");
const MAX_PAGINAS = 60;
const INTENTOS = 3;

if (BASE.startsWith("http://")) {
  console.warn("Aviso: descarga por HTTP sin cifrar. Revisa los cambios de datos/articulos.json antes de reindexar.");
}

async function obtener(url: string): Promise<Response> {
  let ultimo: unknown;
  for (let intento = 1; intento <= INTENTOS; intento++) {
    try {
      const r = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (asistente-laboral)" },
        signal: AbortSignal.timeout(30_000),
      });
      if (r.ok || r.status === 404) return r;
      ultimo = new Error(`${url} respondió ${r.status}`);
    } catch (error) {
      ultimo = error;
    }
    await new Promise((r) => setTimeout(r, 1000 * intento));
  }
  throw new Error(`No pude descargar ${url} tras ${INTENTOS} intentos: ${(ultimo as Error)?.message ?? ultimo}`);
}

await mkdir(DESTINO, { recursive: true });
const decodificador = new TextDecoder("iso-8859-1"); // el sitio publica en Latin-1
const huellas: string[] = [];

const paginas = ["", ...Array.from({ length: MAX_PAGINAS }, (_, i) => `_pr${String(i + 1).padStart(3, "0")}`)];
let descargadas = 0;
let terminoEn404 = false;
for (const sufijo of paginas) {
  const url = `${BASE}${sufijo}.html`;
  const respuesta = await obtener(url);
  if (respuesta.status === 404) {
    if (descargadas === 0) throw new Error(`La primera página (${url}) no existe: ¿cambió la dirección del Senado?`);
    console.log(`Fin: ${url} no existe (404)`);
    terminoEn404 = true;
    break;
  }
  const bytes = new Uint8Array(await respuesta.arrayBuffer());
  const html = decodificador.decode(bytes);
  const nombre = `cst${sufijo || "_indice"}.html`;
  await writeFile(join(DESTINO, nombre), html, "utf8");
  huellas.push(`${createHash("sha256").update(bytes).digest("hex")}  ${nombre}`);
  descargadas++;
  console.log(`${join(DESTINO, nombre)}  ${html.length} caracteres`);
  await new Promise((r) => setTimeout(r, 800)); // sin apurar al servidor del Senado
}
if (!terminoEn404) {
  throw new Error(`Se llegó al tope de ${MAX_PAGINAS} páginas sin encontrar el final: súbelo en descargar.ts.`);
}
await writeFile(join(DESTINO, "SHA256SUMS"), huellas.join("\n") + "\n");
console.log(`${descargadas} páginas descargadas.`);
