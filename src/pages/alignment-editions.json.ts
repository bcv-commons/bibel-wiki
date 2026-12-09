import editions from "../../config/alignment-editions.json"

/** Each part-alignments edition's verse map and tokenizer version, for
 *  src/lib/reader/partAlignments.ts (from scripts/update-alignment-editions.mjs). */
export function GET() {
  const { maps, languages } = editions as { maps: string[]; languages: unknown }
  return new Response(JSON.stringify({ maps, languages }), { headers: { "Content-Type": "application/json" } })
}
