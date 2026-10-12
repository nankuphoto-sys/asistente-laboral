/**
 * Embeddings locales con Ollama: sin costo por llamada y sin mandar el texto a la nube.
 * Modelo por defecto: bge-m3 (multilingüe, 1024 dimensiones, bueno en español).
 */
export const MODELO_EMBEDDINGS = process.env.EMBEDDINGS_MODEL ?? "bge-m3";
export const DIMENSIONES = 1024;
const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://localhost:11434";

export async function embeber(textos: string[]): Promise<number[][]> {
  let respuesta: Response;
  try {
    respuesta = await fetch(`${OLLAMA_URL}/api/embed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODELO_EMBEDDINGS, input: textos }),
    });
  } catch {
    throw new Error(`No pude conectarme a Ollama en ${OLLAMA_URL}. ¿Está abierto?`);
  }
  if (!respuesta.ok) {
    const detalle = await respuesta.text();
    throw new Error(
      `Ollama respondió ${respuesta.status}: ${detalle}. Si falta el modelo: ollama pull ${MODELO_EMBEDDINGS}`,
    );
  }
  const { embeddings } = (await respuesta.json()) as { embeddings: number[][] };
  if (embeddings.length !== textos.length || embeddings[0]?.length !== DIMENSIONES) {
    throw new Error(`Ollama devolvió ${embeddings.length} vectores de ${embeddings[0]?.length} dimensiones; esperaba ${DIMENSIONES}.`);
  }
  return embeddings;
}

/** pgvector recibe los vectores como texto: "[0.1,0.2,...]". */
export const aVector = (v: number[]) => `[${v.join(",")}]`;
