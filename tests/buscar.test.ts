import { describe, expect, it } from "vitest";
import { articulosEnOrden, articulosMencionados, consultaDeTexto, fusionarRRF } from "../src/buscar.js";

describe("articulosMencionados", () => {
  it("detecta referencias explícitas a artículos", () => {
    expect(articulosMencionados("¿Qué dice el artículo 22 del Código?")).toEqual(["22"]);
    expect(articulosMencionados("Según el art. 185-A y el Artículo 64")).toEqual(["185-A", "64"]);
    expect(articulosMencionados("¿Cuántos días de vacaciones me tocan?")).toEqual([]);
  });
});

describe("consultaDeTexto", () => {
  it("normaliza, quita palabras cortas y números, y une con OR", () => {
    expect(consultaDeTexto("¿Cuántos días de vacaciones en 2026?")).toBe("cuantos | dias | vacaciones");
    expect(consultaDeTexto("¿y?")).toBeNull();
  });
});

describe("fusionarRRF", () => {
  it("premia lo que aparece arriba en ambas listas", () => {
    const fusion = fusionarRRF([
      ["a", "b", "c"],
      ["b", "d", "a"],
    ]);
    expect(fusion[0]).toBe("b"); // 2.º y 1.º: suma más que "a" (1.º y 3.º)
    expect(fusion).toEqual(expect.arrayContaining(["a", "b", "c", "d"]));
  });

  it("con una sola lista conserva el orden", () => {
    expect(fusionarRRF([["x", "y", "z"]])).toEqual(["x", "y", "z"]);
  });
});

describe("articulosEnOrden", () => {
  it("devuelve artículos distintos en el orden del primer fragmento", () => {
    expect(
      articulosEnOrden([
        { id: 1, articulo: "236" },
        { id: 2, articulo: "239" },
        { id: 3, articulo: "236" },
      ]),
    ).toEqual(["236", "239"]);
  });
});
