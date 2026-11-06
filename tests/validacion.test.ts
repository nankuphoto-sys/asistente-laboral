import { describe, expect, it } from "vitest";
import { normalizarNumero, validarArticulos, type Articulo } from "../src/articulos.js";
import { describirError } from "../src/errores.js";

describe("normalizarNumero", () => {
  it("unifica las formas de escribir un artículo", () => {
    expect(normalizarNumero("art. 186")).toBe("186");
    expect(normalizarNumero("Artículo 167A")).toBe("167-A");
    expect(normalizarNumero("167 - a")).toBe("167-A");
    expect(normalizarNumero("185-A")).toBe("185-A");
  });
});

describe("validarArticulos", () => {
  const art = (n: number, texto = "texto"): Articulo => ({ numero: String(n), titulo: "", seccion: "", texto, derogado: false, url: "" });
  const completo = Array.from({ length: 500 }, (_, i) => art(i + 1));

  it("acepta un corpus completo", () => {
    expect(validarArticulos(completo)).toEqual({ errores: [], avisos: [] });
  });

  it("rechaza un corpus demasiado chico (descarga truncada) y artículos sin texto", () => {
    expect(validarArticulos(completo.slice(0, 100)).errores).toHaveLength(1);
    expect(validarArticulos([...completo.slice(1), art(1, "  ")]).errores[0]).toContain("sin texto");
  });

  it("avisa de huecos en la numeración", () => {
    const sinUno = completo.filter((a) => a.numero !== "250");
    expect(validarArticulos(sinUno).avisos[0]).toContain("250");
  });
});

describe("describirError", () => {
  it("reconoce ECONNREFUSED aunque venga dentro de un AggregateError con mensaje vacío", () => {
    const error = new AggregateError([Object.assign(new Error(""), { code: "ECONNREFUSED" })], "");
    expect(describirError(error)).toContain("docker compose up -d");
  });

  it("reconoce una API key inválida por el status, no por una cadena suelta", () => {
    expect(describirError(Object.assign(new Error("fallo"), { status: 401 }))).toContain("ANTHROPIC_API_KEY");
    expect(describirError(new Error("Ollama respondió 401"))).toBe("Ollama respondió 401");
  });

  it("nunca devuelve un mensaje vacío", () => {
    expect(describirError(Object.assign(new Error(""), { code: "EPIPE" }))).toContain("EPIPE");
  });
});
