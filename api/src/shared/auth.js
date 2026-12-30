// Mismo patrón de autenticación que amd-event-platform y amd-seed-units:
// Azure Static Web Apps inyecta este header cuando alguien inició sesión
// con un proveedor configurado. Aquí usamos GitHub igual que en los otros
// dos, por la misma razón: el tenant de AMD bloquea tanto el consentimiento
// de admin para la app compartida de Entra ID/Static Web Apps como el
// autoregistro de App Registrations propias.
function getClientPrincipal(request) {
  const header = request.headers.get("x-ms-client-principal");
  if (!header) return null;
  try {
    const decoded = Buffer.from(header, "base64").toString("utf-8");
    return JSON.parse(decoded);
  } catch {
    return null;
  }
}

// Igual que amd-seed-units: toda la app es interna (nada de rutas públicas
// anónimas), así que hay dos listas, no una:
// - ALLOWED_GITHUB_USERNAMES: cualquiera que pueda entrar y usar la app.
// - ADMIN_GITHUB_USERNAMES: subconjunto que ve/edita TODAS las subregiones
//   y accede a la exportación consolidada (el resto solo ve/crea en la suya,
//   vía OWNER_SUBREGION_MAP).
// Agregar a alguien del equipo es editar estas Application Settings en el
// Static Web App — no hace falta tocar código ni redeploy. Si ya diste de
// alta a alguien en amd-seed-units, puedes reusar exactamente los mismos
// valores aquí (mismo equipo, misma estructura de subregiones).
function parseList(envValue, fallback) {
  return (envValue || fallback)
    .split(",")
    .map((u) => u.trim().toLowerCase())
    .filter(Boolean);
}

function getAllowedUsernames() {
  return parseList(process.env.ALLOWED_GITHUB_USERNAMES, "mpreciad72");
}

function getAdminUsernames() {
  return parseList(process.env.ADMIN_GITHUB_USERNAMES, "mpreciad72");
}

// OWNER_SUBREGION_MAP: "usuario1:CCACE,usuario2:ACPE,usuario3:MX"
// Le dice a la app a qué subregión pertenece cada colaborador, para que por
// default solo vea/cree campañas de la suya. Un admin no necesita estar en
// este mapa (ve todo sin importar su subregión).
function getOwnerSubregionMap() {
  const raw = process.env.OWNER_SUBREGION_MAP || "";
  const map = {};
  raw.split(",").forEach((pair) => {
    const [user, subregion] = pair.split(":").map((s) => (s || "").trim());
    if (user && subregion) map[user.toLowerCase()] = subregion;
  });
  return map;
}

function getUsername(principal) {
  if (!principal || principal.identityProvider !== "github") return null;
  return (principal.userDetails || "").toLowerCase();
}

// Devuelve null si no puede usar la app, o { username, isAdmin, subregion }
// (subregion es null para un admin, o si a un usuario normal no se le
// asignó ninguna en OWNER_SUBREGION_MAP todavía — en ese caso puede ver
// pero no crear, hasta que se le asigne una).
function resolveAccess(request) {
  const principal = getClientPrincipal(request);
  const username = getUsername(principal);
  if (!username || !getAllowedUsernames().includes(username)) return null;
  const isAdmin = getAdminUsernames().includes(username);
  const subregion = isAdmin ? null : getOwnerSubregionMap()[username] || null;
  return { username, isAdmin, subregion };
}

module.exports = { getClientPrincipal, resolveAccess };
