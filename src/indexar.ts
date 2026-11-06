import "dotenv/config";
import { conectar, ESQUEMA } from "./db.js";
import { leerArticulos } from "./datos.js";
import { aVector, DIMENSIONES, embeber, MODELO_EMBEDDINGS } from "./embeddings.js";
import { describirError } from "./errores.js";
import { fragmentar } from "./fragmentos.js";
import { normalizar } from "./texto.js";

/** Lee datos/articulos.json, lo parte en fragmentos, calcula sus vectores y los guarda en pgvector. */
const { articulos, huella } = await leerArticulos();
const fragmentos = articulos.flatMap(fragmentar);
console.log(`${articulos.length} artículos → ${fragmentos.length} fragmentos. Embeddings con ${MODELO_EMBEDDINGS}...`);

const pool = conectar();
try {
  // 1. Primero todos los vectores (lo lento y lo que más falla). Si Ollama cae aquí, la base no se toca.
  const inicio = Date.now();
  const LOTE = 32;
  const vectores: number[][] = [];
  for (let i = 0; i < fragmentos.length; i += LOTE) {
    const lote = fragmentos.slice(i, i + LOTE);
    vectores.push(...(await embeber(lote.map((f) => f.contenido))));
    process.stdout.write(`\r${Math.min(i + LOTE, fragmentos.length)}/${fragmentos.length}`);
  }

  // 2. Después, el reemplazo del índice en una sola transacción: o queda completo o queda el anterior.
  const cliente = await pool.connect();
  try {
    await cliente.query("BEGIN");
    await cliente.query(ESQUEMA);
    for (let i = 0; i < fragmentos.length; i += LOTE) {
      const lote = fragmentos.slice(i, i + LOTE);
      const valores: unknown[] = [];
      const filas = lote.map((f, j) => {
        valores.push(f.articulo, f.parte, f.contenido, normalizar(f.contenido), aVector(vectores[i + j]));
        const b = j * 5;
        return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}::vector)`;
      });
      await cliente.query(
        `INSERT INTO fragmentos (articulo, parte, contenido, busqueda, embedding) VALUES ${filas.join(", ")}`,
        valores,
      );
    }
    await cliente.query(
      "INSERT INTO indice_meta (modelo, dimensiones, huella, articulos, fragmentos) VALUES ($1, $2, $3, $4, $5)",
      [MODELO_EMBEDDINGS, DIMENSIONES, huella, articulos.length, fragmentos.length],
    );
    await cliente.query("COMMIT");
  } catch (error) {
    await cliente.query("ROLLBACK");
    throw error;
  } finally {
    cliente.release();
  }
  console.log(`\nListo en ${((Date.now() - inicio) / 1000).toFixed(1)} s.`);
} catch (error) {
  console.error(`\n${describirError(error)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
