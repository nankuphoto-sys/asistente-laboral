import type pg from "pg";
import { normalizarNumero } from "./articulos.js";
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

/**
 * Números de artículo que un texto menciona explícitamente: "artículo 64", "art. 185-A", "art. 167A".
 * Una letra suelta solo cuenta pegada al número o con guion ("64 y" no es "64-Y"), y "4o" es el ordinal del 4.
 */
export function articulosMencionados(texto: string): string[] {
  const patron = /\bart(?:[ií]culos?|s?\.)?\s*(\d{1,3}(?:\s*-\s*[a-z]\b|[a-np-z](?![a-z]))?)(?!\d)/gi;
  return [...texto.matchAll(patron)].map((m) => normalizarNumero(m[1]));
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

async function porVector(pool: pg.Pool, vector: number[], limite = CANDIDATOS): Promise<Fila[]> {
  const { rows } = await pool.query<Fila>(
    "SELECT id, articulo FROM fragmentos ORDER BY embedding <=> $1::vector LIMIT $2",
    [aVector(vector), limite],
  );
  return rows;
}

/** Una palabra que aparece en más de esta fracción de fragmentos no sirve para distinguir ("trabajo", "salario"). */
export const FRECUENCIA_MAXIMA = 0.1;

interface Estadisticas {
  /** En cuántos fragmentos aparece cada lexema. */
  ndoc: Map<string, number>;
  total: number;
}

// ts_stat recorre toda la tabla: se calcula una vez por conexión y no en cada pregunta.
// (El índice solo cambia con `npm run indexar`, que es otro proceso.)
const estadisticasPorPool = new WeakMap<pg.Pool, Promise<Estadisticas>>();

function estadisticas(pool: pg.Pool): Promise<Estadisticas> {
  let promesa = estadisticasPorPool.get(pool);
  if (!promesa) {
    promesa = (async () => {
      const [stats, total] = await Promise.all([
        pool.query<{ word: string; ndoc: number }>("SELECT word, ndoc FROM ts_stat('SELECT tsv FROM fragmentos')"),
        pool.query<{ total: number }>("SELECT count(*)::int AS total FROM fragmentos"),
      ]);
      return { ndoc: new Map(stats.rows.map((r) => [r.word, r.ndoc])), total: total.rows[0].total };
    })();
    estadisticasPorPool.set(pool, promesa);
    promesa.catch(() => estadisticasPorPool.delete(pool));
  }
  return promesa;
}

/**
 * Raíces (lexemas en español) de la pregunta que sí distinguen: se descartan las que aparecen en
 * demasiados fragmentos. Postgres no pondera por rareza como BM25 (IDF), así que sin este filtro
 * las palabras comunes dominan el ranking.
 */
export async function lexemasDistintivos(pool: pg.Pool, pregunta: string): Promise<string[]> {
  const consulta = consultaDeTexto(pregunta);
  if (!consulta) return [];
  const [{ ndoc, total }, { rows }] = await Promise.all([
    estadisticas(pool),
    pool.query<{ lexema: string }>(
      "SELECT DISTINCT unnest(tsvector_to_array(to_tsvector('spanish', $1))) AS lexema",
      [consulta.replace(/ \| /g, " ")],
    ),
  ]);
  return rows
    .map((r) => r.lexema)
    .filter((l) => (ndoc.get(l) ?? 0) > 0 && (ndoc.get(l) ?? 0) / total <= FRECUENCIA_MAXIMA);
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

/** De los artículos que la pregunta nombra, solo los que existen en el índice (uno inventado no debe ocupar un lugar). */
async function mencionadosExistentes(pool: pg.Pool, pregunta: string): Promise<string[]> {
  const mencionados = [...new Set(articulosMencionados(pregunta))];
  if (mencionados.length === 0) return [];
  const { rows } = await pool.query<{ articulo: string }>(
    "SELECT DISTINCT articulo FROM fragmentos WHERE articulo = ANY($1::text[])",
    [mencionados],
  );
  const existen = new Set(rows.map((r) => r.articulo));
  return mencionados.filter((n) => existen.has(n));
}

/** Devuelve los números de los artículos más relevantes para la pregunta, del más al menos relevante. */
export async function buscarArticulos(
  pool: pg.Pool,
  pregunta: string,
  modo: Modo = MODO_POR_DEFECTO,
  cantidad = ARTICULOS_POR_PREGUNTA,
): Promise<string[]> {
  let articulos: string[];
  if (modo === "texto") {
    articulos = articulosEnOrden(await porTexto(pool, pregunta));
  } else {
    const [vector] = await embeber([pregunta]);
    let v = await porVector(pool, vector);
    // El límite es por fragmento: si los artículos largos ocupan muchos, se piden más hasta tener suficientes artículos distintos.
    if (articulosEnOrden(v).length < cantidad) v = await porVector(pool, vector, CANDIDATOS * 4);
    if (modo === "vector") {
      articulos = articulosEnOrden(v);
    } else {
      const t = await porTexto(pool, pregunta);
      const porId = new Map([...v, ...t].map((f) => [String(f.id), f]));
      const fusion = fusionarRRF([v.map((f) => String(f.id)), t.map((f) => String(f.id))]);
      articulos = articulosEnOrden(fusion.map((id) => porId.get(id)!));
    }
  }
  // Si la pregunta nombra un artículo (que existe), ese va primero (en cualquier modo).
  const mencionados = await mencionadosExistentes(pool, pregunta);
  return [...new Set([...mencionados, ...articulos])].slice(0, cantidad);
}
