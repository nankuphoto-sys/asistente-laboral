import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { extraerArticulos, type Articulo } from "./articulos.js";

/** Convierte el HTML descargado en datos/articulos.json (un objeto por artículo). */
const ORIGEN = join("fuentes", "html");
const URL_BASE = "http://www.secretariasenado.gov.co/senado/basedoc/";

// La página principal (cst_indice) trae los primeros artículos; las _prNNN, el resto en orden.
const archivos = (await readdir(ORIGEN)).filter((f) => /^cst_(indice|pr\d+)\.html$/.test(f)).sort((a, b) =>
  a === "cst_indice.html" ? -1 : b === "cst_indice.html" ? 1 : a.localeCompare(b),
);
if (archivos.length === 0) {
  console.error("No hay HTML en fuentes/html/. Corre primero: npm run descargar");
  process.exit(1);
}

const articulos: Articulo[] = [];
const vistos = new Set<string>();
for (const archivo of archivos) {
  const html = await readFile(join(ORIGEN, archivo), "utf8");
  const pagina = archivo === "cst_indice.html" ? "codigo_sustantivo_trabajo.html" : archivo.replace(/^cst/, "codigo_sustantivo_trabajo");
  for (const a of extraerArticulos(html, URL_BASE + pagina)) {
    if (vistos.has(a.numero)) continue; // por si una página repite un artículo
    vistos.add(a.numero);
    articulos.push(a);
  }
}

await mkdir("datos", { recursive: true });
await writeFile(join("datos", "articulos.json"), JSON.stringify(articulos, null, 2));
const derogados = articulos.filter((a) => a.derogado).length;
console.log(`${articulos.length} artículos (${derogados} marcados como derogados) en datos/articulos.json`);
