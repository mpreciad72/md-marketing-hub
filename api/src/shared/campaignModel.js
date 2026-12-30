// Modelo de datos de la tabla Campaigns (Table Storage).
//
// PartitionKey = subregión (CCACE/ACPE/MX) — mismo esquema de control de
// acceso que amd-seed-units, reutilizando a propósito los mismos 3 valores
// para que el mismo OWNER_SUBREGION_MAP funcione en ambas apps. OJO: los
// archivos reales de planeación (ej. MarketingPlanningFY27.csv) usan
// "CACE" (una sola C) en su columna Subregión — es el mismo grupo, solo
// una convención de escritura distinta; se normaliza a "CCACE" al importar
// o capturar a mano.
//
// RowKey = el propio Campaign ID (texto legible, ej.
// "Q3_2026_LATAM_CACE_Client_OEM_HP Partnership_Event") en vez de un UUID.
// Esto es deliberado: ese mismo texto es el que se sube a Salesforce como
// Campaign Name, y es la llave con la que más adelante se cruzan las
// Oportunidades (campo "Campaign" de la bajada de Salesforce) — usarlo
// directo como RowKey evita tener que mantener un mapeo aparte.
//
// El Campaign ID se calcula UNA SOLA VEZ al crear la campaña y ya no
// cambia aunque se editen los demás campos después — igual que en
// Salesforce, donde el Nombre de una Campaña ya creada no debería moverse
// solo. Si se necesita corregir el ID (por un error de captura), hay que
// borrar y crear de nuevo, no editarlo in place.
//
// IMPORTANTE (aprendido 2026-12-30 al importar datos reales de FY27):
// las listas de abajo (INITIATIVE_TYPES, ACTIVITY_TYPES, etc.) son solo
// SUGERENCIAS para el <datalist> del formulario, NO una validación
// estricta. La primera versión de este archivo sí forzaba esos campos a
// coincidir exactamente con una lista cerrada, y cualquier valor real que
// no calzara (ej. "OEM Approach", "Partner Enablement", "Giveaways /
// Loyalty" — ninguno estaba en la lista original de 3 valores) se
// guardaba como "" — perdiendo silenciosamente la clasificación real de
// la campaña. El documento de Salesforce_Campaign_Model_Extended.xlsx daba
// EJEMPLOS de valores típicos, no la lista completa y cerrada del picklist
// real. Ahora se guarda el valor tal cual venga, sin descartarlo.
const SUBREGIONS = ["CCACE", "ACPE", "MX"];

// Agrupación más fina usada en la convención de nombre histórica del Hub —
// no necesariamente 1:1 con la subregión de arriba (ver nota en la memoria
// del proyecto: esto es un supuesto a confirmar con Marco, no una regla
// cerrada). Se deja como sugerencia (datalist), no como opción cerrada.
const REGION_SUGGESTIONS = ["LATAM_Sola", "LATAM_Colombia", "LATAM_CACE", "LATAM_MX"];

const SEGMENTS = ["Client", "Server"];

const STATUS_SUGGESTIONS = ["Planning", "Creado", "Execution", "Finished", "Cancelled", "Postponed", "Out of scope"];

// Sugerencias, no picklist cerrado — ver nota arriba. Lista ampliada con
// los 8 valores reales vistos en MarketingPlanningFY27.csv además de los 3
// de ejemplo del documento de Salesforce.
const INITIATIVE_TYPE_SUGGESTIONS = [
  "Engagement", "Acquisition", "Sponsorship", "Customer Acquisition", "Giveaways / Loyalty",
  "OEM Approach", "Partner Enablement", "Partnership", "Seed Unit",
];
const ACTIVITY_TYPE_SUGGESTIONS = ["Event", "Digital", "Training", "PR"];
const SPEND_TYPE_SUGGESTIONS = ["Media", "Event", "Branding"];
const PRIORITY_LEVEL_SUGGESTIONS = ["Baseline", "Strategic", "High"];

// "Vendor type" = el segmento de la convención de ID que dice quién es
// dueño/ejecuta la actividad (AMD propio, un OEM, o un Partner) — visto en
// los IDs históricos como "..._AMD_..." / "..._OEM_...".
const VENDOR_TYPE_SUGGESTIONS = ["AMD", "OEM", "Partner"];

// Encabezados de columna EXACTOS para el CSV de exportación hacia
// Salesforce (ver campaignsExport.js) — mismo orden y mismas etiquetas que
// Salesforce_Campaign_Model_Extended.xlsx, para que Marco pueda mapear cada
// columna 1:1 en el asistente de importación de Salesforce sin adivinar.
// Los campos agregados después (bucket, category, audience, etc.) NO están
// aquí a propósito: son datos operativos del Hub, no campos confirmados
// del objeto Campaign de Salesforce.
const SALESFORCE_EXPORT_COLUMNS = [
  { header: "Campaign Name", field: "campaignId" },
  { header: "Fiscal Year (FY)", field: "fiscalYear" },
  { header: "Quarter", field: "quarter" },
  { header: "Business Priority", field: "businessPriority" },
  { header: "Priority Level", field: "priorityLevel" },
  { header: "ZBB / Budget Bucket", field: "zbbBucket" },
  { header: "Initiative Type", field: "initiativeType" },
  { header: "Initiative Name", field: "initiativeName" },
  { header: "Top Account", field: "topAccount" },
  { header: "Activity Type", field: "activityType" },
  { header: "Spend Type", field: "spendType" },
  { header: "Planned Budget", field: "plannedBudget" },
  { header: "Actual Budget", field: "actualBudget" },
  { header: "Planned Attendees", field: "plannedAttendees" },
  { header: "Actual Attendees", field: "actualAttendees" },
  { header: "Planned Units", field: "plannedUnits" },
  { header: "Actual Units", field: "actualUnits" },
  { header: "Impressions", field: "impressions" },
  { header: "Clicks", field: "clicks" },
  { header: "Engagement", field: "engagement" },
];

function safeParse(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

// Sanea el texto que compone el Campaign ID para que sea válido como
// RowKey de Table Storage (no puede traer "/", "\\", "#", "?", ni ser
// exactamente "." o "..") — los espacios SÍ se conservan porque los IDs
// históricos del Hub los traen (ej. "HP Partnership").
function sanitizeIdPart(value) {
  return String(value || "").replace(/[/\\#?]/g, "-").trim();
}

// Arma el Campaign ID siguiendo la convención observada en los datos reales
// del Hub: {Quarter}_{FiscalYear}_{Region}_{Segment}_{VendorType}_{InitiativeName}_{ActivityType}
// ej. Q3_2026_LATAM_CACE_Client_OEM_HP Partnership_Event
// Si falta algún segmento (ej. no hay Activity Type, como en las filas
// importadas de MarketingPlanningFY27.csv), simplemente se omite esa
// parte del ID en vez de inventar un valor — no se adivina.
function buildCampaignId(fields) {
  const parts = [
    fields.quarter,
    fields.fiscalYear,
    fields.region,
    fields.segment,
    fields.vendorType,
    fields.initiativeName,
    fields.activityType,
  ].map(sanitizeIdPart);
  return parts.filter(Boolean).join("_");
}

function toNumber(value) {
  if (value === "" || value == null) return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function buildCampaignEntity(subregion, campaignId, body, createdBy, existing) {
  const now = new Date().toISOString();
  return {
    partitionKey: subregion,
    rowKey: campaignId,
    campaignId,
    // Los siguientes campos antes se forzaban contra una lista cerrada;
    // ahora se guarda el texto real tal cual se capturó o se importó (ver
    // nota grande al inicio del archivo).
    status: body.status || "Planning",
    region: body.region || "",
    country: body.country || "",
    segment: body.segment || "",
    quarter: body.quarter || "",
    fiscalYear: body.fiscalYear || "",
    businessPriority: body.businessPriority || "",
    priorityLevel: body.priorityLevel || "",
    zbbBucket: body.zbbBucket || "",
    initiativeType: body.initiativeType || "",
    initiativeName: body.initiativeName || "",
    topAccount: body.topAccount || "",
    activityType: body.activityType || "",
    spendType: body.spendType || "",
    plannedBudget: toNumber(body.plannedBudget),
    actualBudget: toNumber(body.actualBudget),
    plannedAttendees: toNumber(body.plannedAttendees),
    actualAttendees: toNumber(body.actualAttendees),
    plannedUnits: toNumber(body.plannedUnits),
    actualUnits: toNumber(body.actualUnits),
    impressions: toNumber(body.impressions),
    clicks: toNumber(body.clicks),
    engagement: toNumber(body.engagement),
    vendorType: body.vendorType || "",
    vendorName: body.vendorName || "",
    ownerNames: body.ownerNames || "",
    startDate: body.startDate || "",
    endDate: body.endDate || "",
    description: body.description || "",
    imageUrl: body.imageUrl || (existing ? existing.imageUrl : "") || "",
    // Campos agregados 2026-12-30 al importar MarketingPlanningFY27.csv —
    // datos operativos del Hub que no son parte de los 19 campos
    // confirmados de Salesforce, pero sí existen en la planeación real.
    bucket: body.bucket || "",
    category: body.category || "",
    audience: body.audience || "",
    funnelObjective: body.funnelObjective || "",
    accountGovernment: body.accountGovernment || "",
    anotherAccount: body.anotherAccount || "",
    distriChannel: body.distriChannel || "",
    typeOfFund: body.typeOfFund || "",
    // Pendiente/Subida — marcado a mano por Marco una vez que de verdad sube
    // el CSV de bulk a Salesforce (ver campaignsMarkSynced.js). Nunca se
    // marca sola para no mentir sobre qué ya quedó reflejado en Salesforce.
    salesforceStatus: existing ? existing.salesforceStatus || "Pendiente" : "Pendiente",
    salesforceSyncedAt: existing ? existing.salesforceSyncedAt || "" : "",
    createdBy: existing ? existing.createdBy : createdBy || "desconocido",
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
  };
}

function deserializeCampaign(entity) {
  return {
    id: entity.rowKey,
    subregion: entity.partitionKey,
    campaignId: entity.campaignId,
    status: entity.status,
    region: entity.region,
    country: entity.country,
    segment: entity.segment,
    quarter: entity.quarter,
    fiscalYear: entity.fiscalYear,
    businessPriority: entity.businessPriority,
    priorityLevel: entity.priorityLevel,
    zbbBucket: entity.zbbBucket,
    initiativeType: entity.initiativeType,
    initiativeName: entity.initiativeName,
    topAccount: entity.topAccount,
    activityType: entity.activityType,
    spendType: entity.spendType,
    plannedBudget: entity.plannedBudget,
    actualBudget: entity.actualBudget,
    plannedAttendees: entity.plannedAttendees,
    actualAttendees: entity.actualAttendees,
    plannedUnits: entity.plannedUnits,
    actualUnits: entity.actualUnits,
    impressions: entity.impressions,
    clicks: entity.clicks,
    engagement: entity.engagement,
    vendorType: entity.vendorType,
    vendorName: entity.vendorName,
    ownerNames: entity.ownerNames,
    startDate: entity.startDate,
    endDate: entity.endDate,
    description: entity.description,
    imageUrl: entity.imageUrl,
    bucket: entity.bucket || "",
    category: entity.category || "",
    audience: entity.audience || "",
    funnelObjective: entity.funnelObjective || "",
    accountGovernment: entity.accountGovernment || "",
    anotherAccount: entity.anotherAccount || "",
    distriChannel: entity.distriChannel || "",
    typeOfFund: entity.typeOfFund || "",
    salesforceStatus: entity.salesforceStatus || "Pendiente",
    salesforceSyncedAt: entity.salesforceSyncedAt || "",
    createdBy: entity.createdBy,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

module.exports = {
  SUBREGIONS,
  REGION_SUGGESTIONS,
  SEGMENTS,
  STATUS_SUGGESTIONS,
  INITIATIVE_TYPE_SUGGESTIONS,
  ACTIVITY_TYPE_SUGGESTIONS,
  SPEND_TYPE_SUGGESTIONS,
  PRIORITY_LEVEL_SUGGESTIONS,
  VENDOR_TYPE_SUGGESTIONS,
  SALESFORCE_EXPORT_COLUMNS,
  safeParse,
  buildCampaignId,
  buildCampaignEntity,
  deserializeCampaign,
};
