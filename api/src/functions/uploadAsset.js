const { app } = require("@azure/functions");
const { resolveAccess } = require("../shared/auth");
const { uploadPublicAsset } = require("../shared/blobClient");

// POST /api/upload-asset — sube la foto de portada de una campaña (va al
// contenedor público). El archivo viaja en base64 dentro del JSON, igual
// que en amd-event-platform / amd-seed-units, para no complicar el backend
// con multipart.
// body: { fileName, contentType, dataBase64 }
app.http("uploadAsset", {
  methods: ["POST"],
  authLevel: "anonymous",
  route: "upload-asset",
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
    if (!body.fileName || !body.dataBase64) {
      return { status: 400, jsonBody: { error: "Faltan fileName o dataBase64." } };
    }

    try {
      const safeName = `${Date.now()}-${body.fileName.replace(/[^a-zA-Z0-9.\-_]/g, "_")}`;
      const buffer = Buffer.from(body.dataBase64, "base64");
      const contentType = body.contentType || "application/octet-stream";
      const url = await uploadPublicAsset(safeName, buffer, contentType);
      return { jsonBody: { url } };
    } catch (err) {
      context.error(err);
      return { status: 500, jsonBody: { error: "Error al subir el archivo.", detail: err.message } };
    }
  },
});
