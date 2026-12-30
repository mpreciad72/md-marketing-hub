const { app } = require("@azure/functions");
const { getCampaignsTable } = require("../shared/tableClient");
const { resolveAccess } = require("../shared/auth");
const { buildCampaignId, buildCampaignEntity, deserializeCampaign, SUBREGIONS } = require("../shared/campaignModel");

// POST /api/campaigns — crea una campaña nueva. El Campaign ID se calcula
// en el servidor (no confiar en uno que mande el cliente) a partir de los
// campos que lo componen, y queda fijo desde este momento.
app.http("campaignsCreate", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "campaigns",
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

    const subregion = access.isAdmin ? body.subregion : access.subregion;
    if (!subregion) {
      return {
        status: 400,
        jsonBody: {
          error: access.isAdmin
            ? "Falta indicar la subregión."
            : "Tu cuenta todavía no tiene una subregión asignada (OWNER_SUBREGION_MAP) — pide que te agreguen antes de crear campañas.",
        },
      };
    }
    if (!SUBREGIONS.includes(subregion)) {
      return { status: 400, jsonBody: { error: `Subregión inválida. Debe ser una de: ${SUBREGIONS.join(", ")}.` } };
    }

    // "activityType" se quedó fuera de los requeridos a propósito: los datos
    // reales de planeación (ej. FY27) traen campañas sin un Activity Type
    // definido (no todas las iniciativas son Event/Digital/Training/PR), y
    // el Campaign ID simplemente omite ese segmento cuando viene vacío.
    const required = ["quarter", "fiscalYear", "region", "segment", "vendorType", "initiativeName"];
    const missing = required.filter((f) => !body[f]);
    if (missing.length) {
      return {
        status: 400,
        jsonBody: { error: `Faltan campos requeridos para armar el Campaign ID: ${missing.join(", ")}.` },
      };
    }

    const campaignId = buildCampaignId(body);
    if (!campaignId) {
      return { status: 400, jsonBody: { error: "No se pudo generar un Campaign ID válido con los datos capturados." } };
    }

    try {
      const table = await getCampaignsTable();
      const entity = buildCampaignEntity(subregion, campaignId, body, access.username, null);
      await table.createEntity(entity);
      return { jsonBody: { success: true, campaign: deserializeCampaign(entity) } };
    } catch (err) {
      if (err.statusCode === 409) {
        return {
          status: 409,
          jsonBody: {
            error:
              "Ya existe una campaña con este mismo Campaign ID (mismo Quarter/FY/Región/Segmento/Vendor/Iniciativa/Tipo de actividad). Revisa que no la hayas creado dos veces, o ajusta el nombre de la iniciativa para diferenciarla.",
          },
        };
      }
      context.error(err);
      return { status: 500, jsonBody: { error: "Error al crear la campaña.", detail: err.message } };
    }
  },
});
