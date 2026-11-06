import type pg from "pg";
import { describe, expect, it, vi } from "vitest";
import type { Articulo } from "../src/articulos.js";
import { responder, type RespuestaModelo } from "../src/responder.js";

// Sin Ollama: el embedding de la pregunta es un vector cualquiera.
vi.mock("../src/embeddings.js", () => ({
  embeber: async () => [[0.1, 0.2]],
  aVector: (v: number[]) => `[${v.join(",")}]`,
  DIMENSIONES: 2,
  MODELO_EMBEDDINGS: "falso",
}));

const art = (numero: string, texto: string): Articulo => ({ numero, titulo: `T${numero}`, seccion: "", texto, derogado: false, url: `u#${numero}` });
const todos = new Map([
  ["186", art("186", "Los trabajadores que hubieren prestado sus servicios durante un año tienen derecho a quince días hábiles.")],
  ["64", art("64", "En todo contrato de trabajo va envuelta la condición resolutoria por incumplimiento.")],
]);

// Base falsa: la búsqueda por vector devuelve fragmentos del 186 y el 64; "ANY(" es la consulta de artículos mencionados.
const pool = {
  query: async (sql: string) => {
    if (sql.includes("ANY(")) return { rows: [] };
    return {
      rows: [
        { id: 1, articulo: "186" },
        { id: 2, articulo: "64" },
      ],
    };
  },
} as unknown as pg.Pool;

const modelo = (r: RespuestaModelo) => ({ invoke: async () => r });

describe("responder (de punta a punta, con modelo y base falsos)", () => {
  it("devuelve la cita verificada y no marca nada cuando todo cuadra", async () => {
    const r = await responder(
      pool,
      todos,
      "¿vacaciones?",
      "vector",
      modelo({
        suficiente: true,
        respuesta: "Tienes quince días hábiles (art. 186).",
        citas: [{ articulo: "186", fragmento: "tienen derecho a quince días hábiles" }],
      }),
    );
    expect(r.citas.map((c) => c.articulo)).toEqual(["186"]);
    expect(r.sin_respaldo).toBe(false);
    expect(r.referencias_sin_respaldo).toEqual([]);
    expect(r.articulos_consultados).toEqual(["186", "64"]);
  });

  it("detecta una respuesta que nombra un artículo respaldado solo por la cita de otro", async () => {
    const r = await responder(
      pool,
      todos,
      "¿despido?",
      "vector",
      modelo({
        suficiente: true,
        respuesta: "Se indemniza (art. 64).",
        citas: [{ articulo: "186", fragmento: "tienen derecho a quince días hábiles" }],
      }),
    );
    expect(r.referencias_sin_respaldo).toEqual(["64"]);
  });

  it("marca sin_respaldo cuando la única cita es trivial", async () => {
    const r = await responder(
      pool,
      todos,
      "¿vacaciones?",
      "vector",
      modelo({ suficiente: true, respuesta: "Algo (art. 186).", citas: [{ articulo: "186", fragmento: "trabajadores" }] }),
    );
    expect(r.sin_respaldo).toBe(true);
    expect(r.citas_rechazadas).toHaveLength(1);
  });
});
