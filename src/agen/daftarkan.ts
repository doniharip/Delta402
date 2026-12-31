/** Mendaftarkan library ke penjual (gratis), mengembalikan ID daftar. */
export async function daftarkan(penjual: string, library: Record<string, string | string[]>): Promise<string> {
  const res = await fetch(`${penjual}/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(library),
    signal: AbortSignal.timeout(15_000),
  });
  const isi = (await res.json().catch(() => ({}))) as { id?: unknown; error?: unknown };
  if (!res.ok || typeof isi.id !== "string") {
    throw new Error(`Registration failed: ${String(isi.error ?? `status ${res.status}`)}`);
  }
  return isi.id;
}
