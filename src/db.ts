import pg from "pg";
import { DIMENSIONES } from "./embeddings.js";

export const DATABASE_URL = process.env.DATABASE_URL ?? "postgresql://laboral:laboral@localhost:5434/laboral";

export function conectar() {
  return new pg.Pool({ connectionString: DATABASE_URL, max: 4 });
}

/**
 * Una fila por fragmento. "embedding" es el vector para la búsqueda por significado;
 * "tsv" es el índice de texto completo en español para la búsqueda por palabras.
 * "busqueda" guarda el contenido sin tildes (para que "duracion" encuentre "duración").
 */
export const ESQUEMA = `
CREATE EXTENSION IF NOT EXISTS vector;
DROP TABLE IF EXISTS fragmentos;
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
`;
