export async function handleWordSigningRoute(request, context) {
  if (!context || typeof context.authenticate !== "function") {
    return Response.json({ error: "Word signing module context is unavailable." }, { status: 503 });
  }
  return Response.json({ error: "Word signing module is not installed." }, { status: 501 });
}
