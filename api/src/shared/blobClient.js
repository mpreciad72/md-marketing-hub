// Versión simplificada del patrón de amd-event-platform / amd-seed-units:
// Fase 1 de Campaigns solo necesita un contenedor público para la foto de
// portada de cada campaña — no hay documentos sensibles todavía, así que no
// se incluye el contenedor privado + SAS (se puede agregar después igual
// que en los otros dos proyectos si llega a hacer falta).
const { BlobServiceClient } = require("@azure/storage-blob");

const connectionString = process.env.AZURE_STORAGE_CONNECTION_STRING;

const PUBLIC_CONTAINER = "campaign-assets";

let blobServiceClient = null;
let containerReady = null;

function getBlobServiceClient() {
  if (!connectionString) {
    throw new Error(
      "Falta la variable de entorno AZURE_STORAGE_CONNECTION_STRING. Configúrala como Application Setting en el Static Web App."
    );
  }
  if (!blobServiceClient) {
    blobServiceClient = BlobServiceClient.fromConnectionString(connectionString);
  }
  return blobServiceClient;
}

async function ensureContainer() {
  if (!containerReady) {
    containerReady = (async () => {
      const service = getBlobServiceClient();
      const container = service.getContainerClient(PUBLIC_CONTAINER);
      await container.createIfNotExists({ access: "blob" });
      return container;
    })();
  }
  return containerReady;
}

async function uploadPublicAsset(fileName, buffer, contentType) {
  const container = await ensureContainer();
  const blockBlobClient = container.getBlockBlobClient(fileName);
  await blockBlobClient.uploadData(buffer, {
    blobHTTPHeaders: { blobContentType: contentType },
  });
  return blockBlobClient.url;
}

module.exports = { uploadPublicAsset };
