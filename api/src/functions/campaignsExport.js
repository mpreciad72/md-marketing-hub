const { app } = require("@azure/functions");
const { getCampaignsTable } = require("../shared/tableClient");
const { resolveAccess } = require("../shared/auth");
const { deserializeCampaign, SALESFORCE_EXPORT_COLUMNS } = require("../shared/campaignModel");

// Encabezados y valores EXACTOS esperados por el asistente de importación
// de Salesforce — ver Salesforce_Campaign_Model_Extended.xlsx. Como no hay
// integración por API (Marco sube el CSV él mismo a mano), basta con que
// las columnas tengan nombres claros para mapear campo por campo, no
// nombres de API de Salesforce (que IT no comparte).
function csvEscape(value) {
  const str = value == null ? "" : String(value);
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(campaigns) {
  const header = SALESFORCE_EXPORT_COLUMNS.map((c) => csvEscape(c.header)).join(",");
  const rows = campaigns.map((c) => SALESFORCE_EXPORT_COLUMNS.map((col) => csvEscape(c[col.field])).join(","));
  return [header, ...rows].join("\r\n");
}

// GET /api/campaigns-export?subregion=CCACE&onlyPending=true
// onlyPending=true filtra a las que todavía no se han marcado como ya
// subidas a Salesforce (ver campaignsMarkSynced.js) — por default trae
// todas las que el usuario puede ver, suba o no las haya marcado.
app.http("campaignsExport", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "campaigns-export",
  handler: async (request, context) => {
    const access = resolveAccess(request);
    if (!access) {
      return { status: 403, jsonBody: { error: "No autorizado. Inicia sesión con una cuenta de GitHub autorizada." } };
    }

    const requestedSubregion = request.query.get("subregion");
    const onlyPending = request.query.get("onlyPending") === "true";
    const effectiveSubregion = access.isAdmin ? requestedSubregion : access.subregion;

    try {
      const table = await getCampaignsTable();
      const filter = effectiveSubregion ? `PartitionKey eq '${effectiveSubregion}'` : undefined;
      let campaigns = [];
      for await (const entity of table.listEntities(filter ? { queryOptions: { filter } } : undefined)) {
        campaigns.push(deserializeCampaign(entity));
      }
      if (onlyPending) {
        campaigns = campaigns.filter((c) => c.salesforceStatus !== "Subida");
      }
      campaigns.sort((a, b) => (a.campaignId < b.campaignId ? -1 : 1));

      const csv = toCsv(campaigns);
      return {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="campaigns-salesforce-${new Date().toISOString().slice(0, 10)}.csv"`,
        },
        body: csv,
      };
    } catch (err) {
      context.error(err);
      return { status: 500, jsonBody: { error: "Error al generar el export.", detail: err.message } };
    }
  },
});
