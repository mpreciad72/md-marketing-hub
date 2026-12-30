const { app } = require("@azure/functions");
const { getCampaignsTable } = require("../shared/tableClient");
const { resolveAccess } = require("../shared/auth");
const { deserializeCampaign } = require("../shared/campaignModel");

// GET /api/campaigns/{subregion}/{campaignId}
app.http("campaignsGet", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "campaigns/{subregion}/{campaignId}",
  handler: async (request, context) => {
    const access = resolveAccess(request);
    if (!access) {
      return { status: 403, jsonBody: { error: "No autorizado. Inicia sesión con una cuenta de GitHub autorizada." } };
    }

    const { subregion, campaignId } = request.params;
    if (!access.isAdmin && access.subregion !== subregion) {
      return { status: 403, jsonBody: { error: "No tienes acceso a esta subregión." } };
    }

    try {
      const table = await getCampaignsTable();
      const entity = await table.getEntity(subregion, campaignId);
      return { jsonBody: { campaign: deserializeCampaign(entity) } };
    } catch (err) {
      if (err.statusCode === 404) {
        return { status: 404, jsonBody: { error: "Campaña no encontrada." } };
      }
      context.error(err);
      return { status: 500, jsonBody: { error: "Error al obtener la campaña.", detail: err.message } };
    }
  },
});
