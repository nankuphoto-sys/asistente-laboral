import { ChatAnthropic } from "@langchain/anthropic";
import type pg from "pg";
import * as z from "zod";
import { normalizarNumero, type Articulo } from "./articulos.js";
import { articulosMencionados, buscarArticulos, MODO_POR_DEFECTO, type Modo } from "./buscar.js";
import { contarPalabras, contieneFrase } from "./texto.js";

export { normalizarNumero };

export const MODELO_POR_DEFECTO = "claude-sonnet-5-5";
/** Una cita más corta que esto ("de", "trabajadores") coincidiría con casi cualquier artículo y no prueba nada. */
export const MINIMO_PALABRAS_CITA = 5;

// Sin límites numéricos: la salida estructurada nativa de Anthropic no los acepta.
export const RespuestaSchema = z.object({
  suficiente: z
    .boolean()
    .describe("true solo si los artículos entregados responden la pregunta; false si no está en ellos"),
  respuesta: z.string().describe("Respuesta en español claro, citando los artículos como (art. 186)"),
  citas: z.array(
    z.object({
      articulo: z.string().describe('Número del artículo citado, por ejemplo "186" o "185-A"'),
      fragmento: z.string().describe("Fragmento copiado literalmente de ese artículo que respalda la respuesta"),
    }),
  ),
});
export type RespuestaModelo = z.infer<typeof RespuestaSchema>;

export interface Cita {
  articulo: string;
  titulo: string;
  fragmento: string;
  url: string;
}

export interface Resultado {
  pregunta: string;
  suficiente: boolean;
  respuesta: string;
  citas: Cita[];
  /** Citas que el modelo inventó o atribuyó a un artículo equivocado; se descartan. */
  citas_rechazadas: RespuestaModelo["citas"];
  /** La respuesta dice tener respaldo pero ninguna cita resistió la verificación. */
  sin_respaldo: boolean;
  /** Artículos que el texto de la respuesta menciona ("art. 64") sin una cita verificada que los respalde. */
  referencias_sin_respaldo: string[];
  articulos_consultados: string[];
}

const INSTRUCCIONES = `Eres un asistente que responde preguntas sobre el Código Sustantivo del Trabajo de Colombia.
Solo puedes usar los artículos que vienen en el mensaje; no uses lo que sepas de memoria, aunque creas saberlo.

Reglas:
1. Si los artículos responden la pregunta, suficiente = true. Si no la responden (el tema no está en ellos, o la pregunta
   es de otra ley, otro país o un dato que el Código no fija, como el valor del salario mínimo de un año), suficiente = false
   y explica en una frase que no lo encuentras en estos artículos. Nunca completes con conocimiento propio.
2. Responde en español claro, para un trabajador sin formación jurídica. Cita cada afirmación con el artículo: "(art. 186)".
3. citas: por cada artículo que uses, copia literalmente un fragmento corto que respalde lo que dices. Sin puntos
   suspensivos ni palabras tuyas.
4. Si un artículo dice que fue derogado o modificado, tenlo en cuenta y dilo. Usa siempre el texto vigente que aparece.
5. No des asesoría para un caso particular; si la situación lo requiere, sugiere consultar con un abogado o el Ministerio del Trabajo.`;

/** Texto con el que el modelo recibe los artículos recuperados. */
export function contexto(articulos: Articulo[]): string {
  return articulos
    .map((a) => `### Artículo ${a.numero}${a.titulo ? ` — ${a.titulo}` : ""}${a.derogado ? " (DEROGADO)" : ""}\n${a.texto}`)
    .join("\n\n");
}

/**
 * Artículos que el texto de la respuesta nombra ("(art. 186)") y que ninguna cita verificada respalda.
 * Sin esto, el modelo podría afirmar algo con "(art. 64)" y dejar de adorno una cita válida de otro artículo.
 */
export function referenciasSinRespaldo(respuesta: string, validas: Cita[]): string[] {
  const respaldados = new Set(validas.map((c) => c.articulo));
  return [...new Set(articulosMencionados(respuesta))].filter((n) => !respaldados.has(n));
}

/** Quita las citas que no aparecen literalmente (y completas, no una palabra suelta) en el artículo que dicen citar. */
export function verificarCitas(citas: RespuestaModelo["citas"], articulos: Map<string, Articulo>) {
  const validas: Cita[] = [];
  const rechazadas: RespuestaModelo["citas"] = [];
  for (const c of citas) {
    const a = articulos.get(normalizarNumero(c.articulo));
    if (a && contarPalabras(c.fragmento) >= MINIMO_PALABRAS_CITA && contieneFrase(a.texto, c.fragmento)) {
      validas.push({ articulo: a.numero, titulo: a.titulo, fragmento: c.fragmento, url: a.url });
    } else {
      rechazadas.push(c);
    }
  }
  return { validas, rechazadas };
}

export function crearModelo(modelo = process.env.ANTHROPIC_MODEL ?? MODELO_POR_DEFECTO) {
  return new ChatAnthropic({ model: modelo }).withStructuredOutput(RespuestaSchema, { method: "jsonSchema" });
}

/** Lo único que `responder` necesita del modelo; permite probarlo con uno falso. */
export interface ModeloRespuesta {
  invoke(mensajes: { role: string; content: string }[]): Promise<RespuestaModelo>;
}

/** RAG completo: recupera artículos, pide la respuesta al modelo y verifica las citas. */
export async function responder(
  pool: pg.Pool,
  todos: Map<string, Articulo>,
  pregunta: string,
  modo: Modo = MODO_POR_DEFECTO,
  modelo: ModeloRespuesta = crearModelo(),
): Promise<Resultado> {
  const numeros = await buscarArticulos(pool, pregunta, modo);
  const recuperados = numeros.map((n) => todos.get(n)).filter((a): a is Articulo => Boolean(a));
  const disponibles = new Map(recuperados.map((a) => [a.numero, a]));

  const r = await modelo.invoke([
    { role: "system", content: INSTRUCCIONES },
    { role: "user", content: `Artículos:\n\n${contexto(recuperados)}\n\nPregunta: ${pregunta}` },
  ]);
  const { validas, rechazadas } = verificarCitas(r.citas, disponibles);

  return {
    pregunta,
    suficiente: r.suficiente,
    respuesta: r.respuesta,
    citas: validas,
    citas_rechazadas: rechazadas,
    sin_respaldo: r.suficiente && validas.length === 0,
    referencias_sin_respaldo: referenciasSinRespaldo(r.respuesta, validas),
    articulos_consultados: numeros,
  };
}
