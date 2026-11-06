import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Articulo } from "./articulos.js";

export const RUTA_ARTICULOS = "datos/articulos.json";

/** Lee datos/articulos.json y calcula su huella, para saber si el índice de la base corresponde a este archivo. */
export async function leerArticulos(): Promise<{ articulos: Articulo[]; huella: string }> {
  const crudo = await readFile(RUTA_ARTICULOS, "utf8");
  return {
    articulos: JSON.parse(crudo) as Articulo[],
    huella: createHash("sha256").update(crudo).digest("hex"),
  };
}
