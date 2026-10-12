import type { Articulo } from "./articulos.js";

/** Un pedazo de un artículo, que es lo que se convierte en vector y se busca. */
export interface Fragmento {
  articulo: string;
  /** Posición del fragmento dentro del artículo (0, 1, 2...). */
  parte: number;
  /** Texto que se indexa: encabezado del artículo + el pedazo. */
  contenido: string;
}

export const TAMANO_OBJETIVO = 1200;
export const TAMANO_MAXIMO = 1800;

/** "Artículo 186 (DURACION) — CAPITULO IV. VACACIONES ANUALES REMUNERADAS." */
export function encabezado(a: Articulo): string {
  const titulo = a.titulo ? ` (${a.titulo})` : "";
  const seccion = a.seccion ? ` — ${a.seccion}` : "";
  return `Artículo ${a.numero}${titulo}${seccion}`;
}

/** Corta un párrafo demasiado largo por oraciones. */
function cortarParrafo(parrafo: string): string[] {
  if (parrafo.length <= TAMANO_MAXIMO) return [parrafo];
  const oraciones = parrafo.match(/[^.;]+[.;]+|\S[^.;]*$/g) ?? [parrafo];
  const piezas: string[] = [];
  let actual = "";
  for (const o of oraciones) {
    if (actual && actual.length + o.length > TAMANO_OBJETIVO) {
      piezas.push(actual.trim());
      actual = "";
    }
    actual += o;
  }
  if (actual.trim()) piezas.push(actual.trim());
  return piezas;
}

/**
 * Parte un artículo en fragmentos de ~1.200 caracteres respetando los párrafos.
 * Cada fragmento repite el párrafo final del anterior (solapamiento) y lleva el encabezado
 * del artículo, para que un pedazo suelto siga diciendo de qué artículo y tema es.
 * La mayoría de los artículos cabe en un solo fragmento.
 */
export function fragmentar(a: Articulo): Fragmento[] {
  const cabeza = encabezado(a);
  const parrafos = a.texto.split("\n").flatMap(cortarParrafo).filter(Boolean);
  if (a.texto.length <= TAMANO_MAXIMO || parrafos.length <= 1) {
    return [{ articulo: a.numero, parte: 0, contenido: `${cabeza}\n${a.texto}` }];
  }

  const grupos: string[][] = [];
  let actual: string[] = [];
  let largo = 0;
  for (const p of parrafos) {
    if (actual.length > 0 && largo + p.length > TAMANO_OBJETIVO) {
      grupos.push(actual);
      const solape = actual[actual.length - 1];
      actual = solape.length < TAMANO_OBJETIVO / 2 ? [solape] : [];
      largo = actual.reduce((s, x) => s + x.length, 0);
    }
    actual.push(p);
    largo += p.length;
  }
  if (actual.length > 0) grupos.push(actual);

  return grupos.map((g, parte) => ({ articulo: a.numero, parte, contenido: `${cabeza}\n${g.join("\n")}` }));
}
