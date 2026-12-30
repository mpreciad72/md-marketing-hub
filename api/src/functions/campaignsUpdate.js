const { app } = require("@azure/functions");
const { getCampaignsTable } = require("../shared/tableClient");
const { resolveAccess } = require("../shared/auth");
const { buildCampaignEntity, deserializeCampaign } = require("../shared/campaignModel");

// PUT /api/campaigns/{subregion}/{campaignId} — edita los campos de una
// campaña YA creada. El Campaign ID (RowKey) nunca cambia aquí a propósito
// (ver nota en campaignModel.js) — si body trae otros valores para los
// campos que componen el ID, se ignoran para ese cálculo y solo se
// actualizan como datos informativos si el formulario los vuelve a enviar
// iguales.
app.http("campaignsUpdate", {
  methods: ["PUT"],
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

    let body;
    try {
      body = await request.json();
    } catch {
      return { status: 400, jsonBody: { error: "Body inválido, se esperaba JSON." } };
    }

    try {
      const table = await getCampaignsTable();
      let existingEntity;
      try {
        existingEntity = await table.getEntity(subregion, campaignId);
      } catch (err) {
        if (err.statusCode === 404) {
          return { status: 404, jsonBody: { error: "Campaña no encontrada." } };
        }
        throw err;
      }
      const existing = { ...existingEntity };
      const updated = buildCampaignEntity(subregion, campaignId, body, access.username, existing);
      await table.updateEntity(updated, "Replace");
      return { jsonBody: { success: true, campaign: deserializeCampaign(updated) } };
    } catch (err) {
      context.error(err);
      return { status: 500, jsonBody: { error: "Error al actualizar la campaña.", detail: err.message } };
    }
  },
});
