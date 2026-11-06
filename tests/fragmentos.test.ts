import { describe, expect, it } from "vitest";
import type { Articulo } from "../src/articulos.js";
import { encabezado, fragmentar, TAMANO_MAXIMO } from "../src/fragmentos.js";

const articulo = (texto: string): Articulo => ({
  numero: "236",
  titulo: "LICENCIA EN LA ÉPOCA DEL PARTO",
  seccion: "CAPITULO V. PROTECCION A LA MATERNIDAD",
  texto,
  derogado: false,
  url: "http://ejemplo#236",
});

describe("fragmentar", () => {
  it("deja un artículo corto en un solo fragmento con su encabezado", () => {
    const f = fragmentar(articulo("1. La trabajadora tiene derecho a una licencia de dieciocho semanas."));
    expect(f).toHaveLength(1);
    expect(f[0].contenido).toBe(
      "Artículo 236 (LICENCIA EN LA ÉPOCA DEL PARTO) — CAPITULO V. PROTECCION A LA MATERNIDAD\n" +
        "1. La trabajadora tiene derecho a una licencia de dieciocho semanas.",
    );
  });

  it("parte un artículo largo por párrafos, con encabezado en cada pedazo y solapamiento", () => {
    const parrafos = Array.from({ length: 8 }, (_, i) => `${i + 1}. ${"Texto del numeral. ".repeat(20)}`);
    const f = fragmentar(articulo(parrafos.join("\n")));
    expect(f.length).toBeGreaterThan(1);
    for (const x of f) {
      expect(x.contenido.startsWith(encabezado(articulo("")))).toBe(true);
      expect(x.contenido.length).toBeLessThan(TAMANO_MAXIMO + 200);
    }
    // El último párrafo de un fragmento se repite al inicio del siguiente.
    const ultimoDelPrimero = f[0].contenido.split("\n").at(-1)!;
    expect(f[1].contenido.split("\n")[1]).toBe(ultimoDelPrimero);
    expect(f.map((x) => x.parte)).toEqual(f.map((_, i) => i));
  });

  it("corta por oraciones un párrafo más largo que el máximo", () => {
    const enorme = "Una oración del parágrafo. ".repeat(150);
    const f = fragmentar(articulo(`${enorme}\n2. Otro numeral.`));
    expect(f.length).toBeGreaterThan(1);
    expect(f.every((x) => x.contenido.length < TAMANO_MAXIMO + 200)).toBe(true);
  });

  it("no corta una referencia como 'art. 186' ni un número como '1.200'", () => {
    const parrafo = "Conforme al art. 186 y al valor de 1.200 pesos se paga lo debido. ".repeat(40);
    for (const x of fragmentar(articulo(parrafo))) expect(x.contenido).not.toMatch(/art\.\n|\b1\.\n/);
  });

  it("corta por palabras una oración sin puntos más larga que el máximo", () => {
    const f = fragmentar(articulo(`${"palabra ".repeat(600)}\n2. Otro numeral.`));
    expect(f.length).toBeGreaterThan(1);
    expect(f.every((x) => x.contenido.length < TAMANO_MAXIMO + 200)).toBe(true);
  });
});
