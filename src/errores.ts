/** Código de error de red/Postgres, también cuando Node lo envuelve en un AggregateError (IPv4 + IPv6 con mensaje vacío). */
function codigoDe(error: unknown): string | undefined {
  const e = error as { code?: string; errors?: { code?: string }[] };
  return e?.code ?? e?.errors?.find((x) => x?.code)?.code;
}

/** Traduce un error a un mensaje útil para quien usa la herramienta desde la terminal. */
export function describirError(error: unknown): string {
  const e = error as { status?: number; message?: string };
  const mensaje = error instanceof Error ? error.message : String(error);
  const codigo = codigoDe(error);
  if (codigo === "ECONNREFUSED" || codigo === "ENOTFOUND" || codigo === "ETIMEDOUT") {
    return "No pude conectarme a la base. ¿Corriste docker compose up -d?";
  }
  if (e?.status === 401 || /authentication_error|invalid x-api-key/i.test(e?.message ?? "")) {
    return "La API key no es válida. Revisa ANTHROPIC_API_KEY en tu archivo .env.";
  }
  return mensaje || `Error sin mensaje${codigo ? ` (${codigo})` : ""}.`;
}
