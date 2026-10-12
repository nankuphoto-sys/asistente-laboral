import type pg from "pg";
import { aVector, embeber } from "./embeddings.js";
import { normalizar } from "./texto.js";

export type Modo = "vector" | "texto" | "hibrido";
export const MODOS: Modo[] = ["vector", "texto", "hibrido"];
/** Elegido por la evaluación: con preguntas en lenguaje cotidiano, la búsqueda por significado fue la más precisa (ver README). */
export const MODO_POR_DEFECTO: Modo = "vector";

/** Cuántos candidatos trae cada búsqueda antes de fusionar, y cuántos artículos llegan al modelo. */
const CANDIDATOS = 30;
export const ARTICULOS_POR_PREGUNTA = 6;

interface Fila {
  id: number;
  articulo: string;
}

/** Números de artículo que la pregunta menciona explícitamente: "artículo 64", "art. 185-A". */
export function articulosMencionados(pregunta: string): string[] {
  return [...pregunta.matchAll(/\bart(?:[ií]culo|\.)?\s*(\d{1,3}(?:\s*-\s*[a-z])?)\b/gi)].map((m) =>
    m[1].replace(/\s+/g, "").toUpperCase(),
  );
}

/** Palabras de la pregunta para la búsqueda por texto, unidas con OR ("vacaciones | dias | ..."). */
export function consultaDeTexto(pregunta: string): string | null {
  const palabras = [...new Set(normalizar(pregunta).split(" ").filter((p) => p.length > 2 && !/^\d+$/.test(p)))];
  return palabras.length ? palabras.join(" | ") : null;
}

/**
 * Reciprocal Rank Fusion: suma 1/(k + posición) de cada lista. Premia lo que aparece arriba
 * en ambas búsquedas sin tener que comparar puntajes de escalas distintas (coseno vs. ts_rank).
 */
export function fusionarRRF(listas: string[][], k = 60): string[] {
  const puntaje = new Map<string, number>();
  for (const lista of listas) {
    lista.forEach((id, i) => puntaje.set(id, (puntaje.get(id) ?? 0) + 1 / (k + i + 1)));
  }
  return [...puntaje.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

/** De una lista de fragmentos ordenada, los artículos distintos en orden de aparición. */
export function articulosEnOrden(filas: Fila[]): string[] {
  return [...new Set(filas.map((f) => f.articulo))];
}

async function porVector(pool: pg.Pool, pregunta: string): Promise<Fila[]> {
  const [vector] = await embeber([pregunta]);
  const { rows } = await pool.query<Fila>(
    "SELECT id, articulo FROM fragmentos ORDER BY embedding <=> $1::vector LIMIT $2",
    [aVector(vector), CANDIDATOS],
  );
  return rows;
}

/** Una palabra que aparece en más de esta fracción de fragmentos no sirve para distinguir ("trabajo", "salario"). */
export const FRECUENCIA_MAXIMA = 0.1;

/**
 * Raíces (lexemas en español) de la pregunta que sí distinguen: se descartan las que aparecen en
 * demasiados fragmentos. Postgres no pondera por rareza como BM25 (IDF), así que sin este filtro
 * las palabras comunes dominan el ranking.
 */
export async function lexemasDistintivos(pool: pg.Pool, pregunta: string): Promise<string[]> {
  const consulta = consultaDeTexto(pregunta);
  if (!consulta) return [];
  const { rows } = await pool.query<{ lexema: string; ndoc: number; total: number }>(
    `WITH q AS (SELECT DISTINCT unnest(tsvector_to_array(to_tsvector('spanish', $1))) AS lexema)
     SELECT q.lexema, COALESCE(s.ndoc, 0)::int AS ndoc, (SELECT count(*) FROM fragmentos)::int AS total
     FROM q LEFT JOIN ts_stat('SELECT tsv FROM fragmentos') s ON s.word = q.lexema`,
    [consulta.replace(/ \| /g, " ")],
  );
  return rows.filter((r) => r.ndoc > 0 && r.ndoc / r.total <= FRECUENCIA_MAXIMA).map((r) => r.lexema);
}

async function porTexto(pool: pg.Pool, pregunta: string): Promise<Fila[]> {
  const lexemas = await lexemasDistintivos(pool, pregunta);
  if (lexemas.length === 0) return [];
  // Los lexemas ya vienen en forma canónica: se arma la consulta OR sin volver a procesarlos.
  const consulta = lexemas.map((l) => `'${l.replace(/'/g, "")}'`).join(" | ");
  const { rows } = await pool.query<Fila>(
    `SELECT id, articulo FROM fragmentos, to_tsquery('simple', $1) q
     WHERE tsv @@ q ORDER BY ts_rank_cd(tsv, q) DESC LIMIT $2`,
    [consulta, CANDIDATOS],
  );
  return rows;
}

/** Devuelve los números de los artículos más relevantes para la pregunta, del más al menos relevante. */
export async function buscarArticulos(
  pool: pg.Pool,
  pregunta: string,
  modo: Modo = MODO_POR_DEFECTO,
  cantidad = ARTICULOS_POR_PREGUNTA,
): Promise<string[]> {
  let articulos: string[];
  if (modo === "vector") {
    articulos = articulosEnOrden(await porVector(pool, pregunta));
  } else if (modo === "texto") {
    articulos = articulosEnOrden(await porTexto(pool, pregunta));
  } else {
    const [v, t] = await Promise.all([porVector(pool, pregunta), porTexto(pool, pregunta)]);
    const porId = new Map([...v, ...t].map((f) => [String(f.id), f]));
    const fusion = fusionarRRF([v.map((f) => String(f.id)), t.map((f) => String(f.id))]);
    articulos = articulosEnOrden(fusion.map((id) => porId.get(id)!));
  }
  // Si la pregunta nombra un artículo, ese va primero (en cualquier modo).
  const mencionados = articulosMencionados(pregunta);
  return [...new Set([...mencionados, ...articulos])].slice(0, cantidad);
}
