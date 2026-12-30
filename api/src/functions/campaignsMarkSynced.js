const { app } = require("@azure/functions");
const { getCampaignsTable } = require("../shared/tableClient");
const { resolveAccess } = require("../shared/auth");

// POST /api/campaigns-mark-synced — body: { items: [{ subregion, campaignId }, ...] }
// Marca a mano un lote de campañas como ya subidas a Salesforce, DESPUÉS de
// que Marco confirmó que el bulk upload en Salesforce funcionó. Nunca se
// marca automáticamente al generar el export, para no mentir sobre qué
// realmente ya quedó reflejado en Salesforce si el upload falla o se
// pospone.
app.http("campaignsMarkSynced", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "campaigns-mark-synced",
  handler: async (request, context) => {
    const access = resolveAccess(request);
    if (!access) {
      return { status: 403, jsonBody: { error: "No autorizado. Inicia sesión con una cuenta de GitHub autorizada." } };
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return { status: 400, jsonBody: { error: "Body inválido, se esperaba JSON." } };
    }
    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length) {
      return { status: 400, jsonBody: { error: "No se mandó ninguna campaña para marcar." } };
    }

    const table = await getCampaignsTable();
    const now = new Date().toISOString();
    let updated = 0;
    const failed = [];

    for (const item of items) {
      const { subregion, campaignId } = item || {};
      if (!subregion || !campaignId) continue;
      if (!access.isAdmin && access.subregion !== subregion) {
        failed.push({ subregion, campaignId, error: "Sin acceso a esta subregión." });
        continue;
      }
      try {
        const entity = await table.getEntity(subregion, campaignId);
        entity.salesforceStatus = "Subida";
        entity.salesforceSyncedAt = now;
        entity.updatedAt = now;
        await table.updateEntity(entity, "Replace");
        updated += 1;
      } catch (err) {
        failed.push({ subregion, campaignId, error: err.message });
      }
    }

    return { jsonBody: { updated, failed } };
  },
});
