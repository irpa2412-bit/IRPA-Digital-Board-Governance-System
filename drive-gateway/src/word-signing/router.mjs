export async function handleWordSigningRoute(request, env) {
  if (env.WORD_SIGNING_MODULE_ENABLED !== "true") return new Response(null, { status: 404 });
  return Response.json({ error: "Word signing module is not installed." }, { status: 501 });
}
