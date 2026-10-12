import "dotenv/config";
import { readFile } from "node:fs/promises";
import type { Articulo } from "./articulos.js";
import { conectar, ESQUEMA } from "./db.js";
import { aVector, embeber, MODELO_EMBEDDINGS } from "./embeddings.js";
import { fragmentar } from "./fragmentos.js";
import { normalizar } from "./texto.js";

/** Lee datos/articulos.json, lo parte en fragmentos, calcula sus vectores y los guarda en pgvector. */
const articulos: Articulo[] = JSON.parse(await readFile("datos/articulos.json", "utf8"));
const fragmentos = articulos.flatMap(fragmentar);
console.log(`${articulos.length} artículos → ${fragmentos.length} fragmentos. Embeddings con ${MODELO_EMBEDDINGS}...`);

const pool = conectar();
try {
  await pool.query(ESQUEMA);
  const inicio = Date.now();
  const LOTE = 32;
  for (let i = 0; i < fragmentos.length; i += LOTE) {
    const lote = fragmentos.slice(i, i + LOTE);
    const vectores = await embeber(lote.map((f) => f.contenido));
    const valores: unknown[] = [];
    const filas = lote.map((f, j) => {
      valores.push(f.articulo, f.parte, f.contenido, normalizar(f.contenido), aVector(vectores[j]));
      const b = j * 5;
      return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}::vector)`;
    });
    await pool.query(
      `INSERT INTO fragmentos (articulo, parte, contenido, busqueda, embedding) VALUES ${filas.join(", ")}`,
      valores,
    );
    process.stdout.write(`\r${Math.min(i + LOTE, fragmentos.length)}/${fragmentos.length}`);
  }
  console.log(`\nListo en ${((Date.now() - inicio) / 1000).toFixed(1)} s.`);
} catch (error) {
  const mensaje = error instanceof Error ? error.message : String(error);
  console.error(
    mensaje.includes("ECONNREFUSED") ? "No pude conectarme a la base. ¿Corriste docker compose up -d?" : mensaje,
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
