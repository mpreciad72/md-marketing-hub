// Helper compartido entre todas las páginas. JS plano a propósito, sin
// framework ni paso de build, igual que amd-event-platform / amd-seed-units.
const Api = (() => {
  async function request(path, options = {}) {
    const res = await fetch(`/api${path}`, {
      ...options,
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    });
    const isJson = (res.headers.get("content-type") || "").includes("application/json");
    const data = isJson ? await res.json().catch(() => null) : await res.text();
    if (!res.ok) {
      const message = (data && data.error) || `Error ${res.status}`;
      throw new Error(message);
    }
    return data;
  }

  return {
    listCampaigns: (subregion) => request(`/campaigns${subregion ? `?subregion=${encodeURIComponent(subregion)}` : ""}`),
    getCampaign: (subregion, id) => request(`/campaigns/${encodeURIComponent(subregion)}/${encodeURIComponent(id)}`),
    createCampaign: (body) => request("/campaigns", { method: "POST", body: JSON.stringify(body) }),
    updateCampaign: (subregion, id, body) =>
      request(`/campaigns/${encodeURIComponent(subregion)}/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(body) }),
    uploadAsset: (fileName, contentType, dataBase64) =>
      request("/upload-asset", { method: "POST", body: JSON.stringify({ fileName, contentType, dataBase64 }) }),
    exportUrl: (subregion, onlyPending) => {
      const params = new URLSearchParams();
      if (subregion) params.set("subregion", subregion);
      if (onlyPending) params.set("onlyPending", "true");
      const qs = params.toString();
      return `/api/campaigns-export${qs ? `?${qs}` : ""}`;
    },
    markSynced: (items) => request("/campaigns-mark-synced", { method: "POST", body: JSON.stringify({ items }) }),
  };
})();

function fileToBase64Payload(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = (reader.result || "").toString().split(",")[1] || "";
      resolve({ fileName: file.name, contentType: file.type || "application/octet-stream", dataBase64: base64 });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function escapeHtml(str) {
  return (str == null ? "" : String(str)).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

// Mismo cálculo que api/src/shared/campaignModel.js::buildCampaignId — se
// duplica aquí nada más para mostrar una vista previa en vivo mientras se
// llena el formulario; el servidor es quien calcula el ID real y definitivo
// al crear la campaña.
function sanitizeIdPartPreview(value) {
  return String(value || "").replace(/[/\\#?]/g, "-").trim();
}

function buildCampaignIdPreview(fields) {
  const parts = [fields.quarter, fields.fiscalYear, fields.region, fields.segment, fields.vendorType, fields.initiativeName, fields.activityType]
    .map(sanitizeIdPartPreview);
  return parts.filter(Boolean).join("_");
}

function salesforceBadge(status) {
  const cls = status === "Subida" ? "subida" : "pendiente";
  const label = status === "Subida" ? "Subida a Salesforce" : "Pendiente";
  return `<span class="badge ${cls}"><span class="dot"></span>${label}</span>`;
}

function formatMoney(n) {
  const num = Number(n) || 0;
  return num.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}
