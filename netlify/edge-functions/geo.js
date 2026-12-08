// The visitor's country, for the "Suggested" languages
// (src/lib/bw/suggested-languages.ts). Netlify works the country out from the
// request's address; nothing is stored or logged here, and the browser asks
// once and keeps the answer itself.
export default (_request, context) =>
  new Response(JSON.stringify({ country: context.geo?.country?.code ?? null }), {
    headers: {
      "content-type": "application/json",
      // Per visitor: never from a shared cache.
      "cache-control": "private, no-store",
    },
  })

export const config = { path: "/geo.json" }
