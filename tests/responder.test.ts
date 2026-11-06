import { describe, expect, it } from "vitest";
import type { Articulo } from "../src/articulos.js";
import { contexto, normalizarNumero, referenciasSinRespaldo, verificarCitas } from "../src/responder.js";

const art = (numero: string, texto: string, derogado = false): Articulo => ({
  numero,
  titulo: `TITULO ${numero}`,
  seccion: "",
  texto,
  derogado,
  url: `http://ejemplo#${numero}`,
});

const disponibles = new Map([
  ["186", art("186", "1. Los trabajadores que hubieren prestado sus servicios durante un año tienen derecho a quince (15) días hábiles consecutivos de vacaciones remuneradas.")],
  ["167-A", art("167-A", "En ningún caso las horas extras de trabajo, diurnas o nocturnas, podrán exceder de dos (2) horas diarias.")],
]);

describe("normalizarNumero", () => {
  it("unifica las formas de escribir un artículo", () => {
    expect(normalizarNumero("art. 186")).toBe("186");
    expect(normalizarNumero("Artículo 167A")).toBe("167-A");
    expect(normalizarNumero("167 - a")).toBe("167-A");
  });
});

describe("verificarCitas", () => {
  it("acepta citas literales aunque cambien tildes o mayúsculas", () => {
    const { validas, rechazadas } = verificarCitas(
      [{ articulo: "186", fragmento: "derecho a quince (15) dias habiles consecutivos de vacaciones" }],
      disponibles,
    );
    expect(validas).toHaveLength(1);
    expect(validas[0]).toMatchObject({ articulo: "186", url: "http://ejemplo#186" });
    expect(rechazadas).toHaveLength(0);
  });

  it("reconoce el artículo aunque el modelo escriba 167A en vez de 167-A", () => {
    const { validas } = verificarCitas(
      [{ articulo: "167A", fragmento: "En ningún caso las horas extras de trabajo" }],
      disponibles,
    );
    expect(validas.map((c) => c.articulo)).toEqual(["167-A"]);
  });

  it("rechaza texto inventado y citas atribuidas a otro artículo o a uno no recuperado", () => {
    const { validas, rechazadas } = verificarCitas(
      [
        { articulo: "186", fragmento: "tienen derecho a veinte días de vacaciones" }, // inventado
        { articulo: "167-A", fragmento: "quince (15) días hábiles consecutivos" }, // es del 186
        { articulo: "64", fragmento: "indemnización" }, // no se le entregó al modelo
      ],
      disponibles,
    );
    expect(validas).toHaveLength(0);
    expect(rechazadas).toHaveLength(3);
  });
});

describe("verificarCitas: citas triviales", () => {
  it("rechaza un fragmento demasiado corto aunque aparezca en el artículo", () => {
    const { validas, rechazadas } = verificarCitas(
      [
        { articulo: "186", fragmento: "trabajadores" },
        { articulo: "186", fragmento: "de" },
      ],
      disponibles,
    );
    expect(validas).toHaveLength(0);
    expect(rechazadas).toHaveLength(2);
  });
});

describe("referenciasSinRespaldo", () => {
  const validas = verificarCitas(
    [{ articulo: "186", fragmento: "derecho a quince (15) dias habiles consecutivos de vacaciones" }],
    disponibles,
  ).validas;

  it("no marca los artículos que tienen una cita verificada", () => {
    expect(referenciasSinRespaldo("Tienes quince días hábiles (art. 186).", validas)).toEqual([]);
  });

  it("marca el artículo nombrado en el texto que ninguna cita respalda", () => {
    expect(referenciasSinRespaldo("Son quince días (art. 186) y se indemniza (art. 64).", validas)).toEqual(["64"]);
  });
});

describe("contexto", () => {
  it("marca los artículos derogados para el modelo", () => {
    expect(contexto([art("438", "<Artículo derogado ...>", true)])).toContain("### Artículo 438 — TITULO 438 (DEROGADO)");
  });
});
