// Idéntico patrón a amd-event-platform / amd-seed-units: un getter cacheado
// por tabla, que crea la tabla sola la primera vez (ignorando el 409 "ya
// existe").
const { TableClient } = require("@azure/data-tables");

const connectionString = process.env.AZURE_STORAGE_CONNECTION_STRING;

let campaignsTablePromise = null;

async function ensureTable(tableName) {
  if (!connectionString) {
    throw new Error(
      "Falta la variable de entorno AZURE_STORAGE_CONNECTION_STRING. Configúrala como Application Setting en el Static Web App (o en local.settings.json para pruebas locales)."
    );
  }
  const client = TableClient.fromConnectionString(connectionString, tableName);
  try {
    await client.createTable();
  } catch (err) {
    if (err.statusCode !== 409) throw err;
  }
  return client;
}

function getCampaignsTable() {
  if (!campaignsTablePromise) campaignsTablePromise = ensureTable("Campaigns");
  return campaignsTablePromise;
}

module.exports = { getCampaignsTable };
