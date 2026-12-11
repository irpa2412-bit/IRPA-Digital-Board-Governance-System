export async function handleElectronicStampRoute(request, env) {
  if (env.ELECTRONIC_STAMP_MODULE_ENABLED !== "true") return new Response(null, { status: 404 });
  return Response.json({ error: "Electronic stamp module is not installed." }, { status: 501 });
}
