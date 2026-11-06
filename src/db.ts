import pg from "pg";
import type { Articulo } from "./articulos.js";
import { DIMENSIONES, MODELO_EMBEDDINGS } from "./embeddings.js";

export const DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://laboral:laboral@localhost:5434/laboral";

export function conectar() {
  return new pg.Pool({ connectionString: DATABASE_URL, max: 4 });
}

/**
 * Una fila por fragmento. "embedding" es el vector para la búsqueda por significado;
 * "tsv" es el índice de texto completo en español para la búsqueda por palabras.
 * "busqueda" guarda el contenido sin tildes (para que "duracion" encuentre "duración").
 * "indice_meta" anota con qué modelo y con qué datos se construyó el índice (ver verificarIndice).
 * `npm run indexar` ejecuta esto dentro de una transacción: si algo falla, el índice anterior queda intacto.
 */
export const ESQUEMA = `
CREATE EXTENSION IF NOT EXISTS vector;
DROP TABLE IF EXISTS fragmentos;
DROP TABLE IF EXISTS indice_meta;
CREATE TABLE fragmentos (
  id         serial PRIMARY KEY,
  articulo   text NOT NULL,
  parte      int  NOT NULL,
  contenido  text NOT NULL,
  busqueda   text NOT NULL,
  embedding  vector(${DIMENSIONES}) NOT NULL,
  tsv        tsvector GENERATED ALWAYS AS (to_tsvector('spanish', busqueda)) STORED
);
CREATE INDEX fragmentos_embedding ON fragmentos USING hnsw (embedding vector_cosine_ops);
CREATE INDEX fragmentos_tsv ON fragmentos USING gin (tsv);
CREATE TABLE indice_meta (
  modelo       text NOT NULL,
  dimensiones  int  NOT NULL,
  huella       text NOT NULL,
  articulos    int  NOT NULL,
  fragmentos   int  NOT NULL,
  creado       timestamptz NOT NULL DEFAULT now()
);
`;

/**
 * Comprueba que el índice de la base corresponde a lo que se va a usar ahora: el mismo modelo de
 * embeddings y el mismo datos/articulos.json. Si no, las búsquedas devolverían resultados sin sentido
 * (o artículos que ya no existen) sin dar ningún error.
 */
export async function verificarIndice(pool: pg.Pool, articulos: Articulo[], huella: string): Promise<void> {
  let fila: { modelo: string; dimensiones: number; huella: string; articulos: number } | undefined;
  try {
    ({
      rows: [fila],
    } = await pool.query("SELECT modelo, dimensiones, huella, articulos FROM indice_meta LIMIT 1"));
  } catch (error) {
    if ((error as { code?: string }).code === "42P01") fila = undefined; // la tabla no existe
    else throw error;
  }
  if (!fila) throw new Error("La base no tiene un índice. Corre: npm run indexar");
  if (fila.modelo !== MODELO_EMBEDDINGS || fila.dimensiones !== DIMENSIONES) {
    throw new Error(
      `El índice se construyó con ${fila.modelo} (${fila.dimensiones} dim.) y ahora se usa ${MODELO_EMBEDDINGS} (${DIMENSIONES}). Corre: npm run indexar`,
    );
  }
  if (fila.huella !== huella || fila.articulos !== articulos.length) {
    throw new Error("datos/articulos.json cambió desde la última indexación. Corre: npm run indexar");
  }
}
