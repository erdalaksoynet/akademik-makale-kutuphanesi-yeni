export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      let databaseConnected = false;
      let databaseError = null;

      try {
        await env.DB.prepare("SELECT 1 AS ok").first();
        databaseConnected = true;
      } catch (error) {
        databaseError = error instanceof Error ? error.message : String(error);
      }

      return Response.json({
        ok: databaseConnected,
        application: "akademik-makale-kutuphanesi-yeni",
        databaseConfigured: Boolean(env.DB),
        databaseConnected,
        aiConfigured: Boolean(env.AI),
        databaseError
      }, {
        status: databaseConnected ? 200 : 503,
        headers: { "Cache-Control": "no-store" }
      });
    }

    return env.ASSETS.fetch(request);
  }
};
