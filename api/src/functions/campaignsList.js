const { app } = require("@azure/functions");
const { getCampaignsTable } = require("../shared/tableClient");
const { resolveAccess } = require("../shared/auth");
const { deserializeCampaign } = require("../shared/campaignModel");

// GET /api/campaigns?subregion=CCACE — toda la app requiere login (ver
// staticwebapp.config.json). Un colaborador normal solo ve su propia
// subregión (la de OWNER_SUBREGION_MAP) sin importar qué pida en el query;
// un admin ve cualquiera, o todas si no manda el parámetro. Mismo patrón
// que amd-seed-units.
app.http("campaignsList", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "campaigns",
  handler: async (request, context) => {
    const access = resolveAccess(request);
    if (!access) {
      return { status: 403, jsonBody: { error: "No autorizado. Inicia sesión con una cuenta de GitHub autorizada." } };
    }

    const requestedSubregion = request.query.get("subregion");
    const effectiveSubregion = access.isAdmin ? requestedSubregion : access.subregion;

    try {
      const table = await getCampaignsTable();
      const filter = effectiveSubregion ? `PartitionKey eq '${effectiveSubregion}'` : undefined;
      const campaigns = [];
      for await (const entity of table.listEntities(filter ? { queryOptions: { filter } } : undefined)) {
        campaigns.push(deserializeCampaign(entity));
      }
      campaigns.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
      return { jsonBody: { campaigns, access: { subregion: access.subregion, isAdmin: access.isAdmin } } };
    } catch (err) {
      context.error(err);
      return { status: 500, jsonBody: { error: "Error al listar campañas.", detail: err.message } };
    }
  },
});
