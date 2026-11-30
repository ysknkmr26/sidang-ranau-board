export function getBoardConfig(env) {
  return {
    boardTitle: env.BOARD_TITLE || "Papan Kenyataan SidangRANAU",
    adminPin: String(env.ADMIN_PIN || "1931"),
    shareKey: String(env.SHARE_KEY || "ranau2026"),
    requireShareKey: String(env.REQUIRE_SHARE_KEY || "false").toLowerCase() === "true",
    tokenSecret: String(env.TOKEN_SECRET || env.ADMIN_PIN || "1931") + "-ranau-corkboard",
  };
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export function checkShareKey(request, env) {
  const cfg = getBoardConfig(env);
  if (!cfg.requireShareKey) return true;
  const url = new URL(request.url);
  const queryKey = url.searchParams.get("key");
  const headerKey = request.headers.get("X-Share-Key");
  return queryKey === cfg.shareKey || headerKey === cfg.shareKey;
}

async function hmacSign(message, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function createAdminToken(env) {
  const cfg = getBoardConfig(env);
  const exp = Date.now() + 24 * 60 * 60 * 1000;
  const payload = String(exp);
  const sig = await hmacSign(payload, cfg.tokenSecret);
  return `${payload}.${sig}`;
}

export async function verifyAdminToken(request, env) {
  const token = request.headers.get("X-Admin-Token") || "";
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const exp = Number(payload);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;

  const cfg = getBoardConfig(env);
  const expectedSig = await hmacSign(payload, cfg.tokenSecret);
  return sig === expectedSig;
}

export async function getPins(env) {
  if (!env.BOARD_KV) return [];
  const raw = await env.BOARD_KV.get("pins", "json");
  return Array.isArray(raw) ? raw : [];
}

export async function savePins(env, pins) {
  if (!env.BOARD_KV) throw new Error("BOARD_KV binding is missing");
  await env.BOARD_KV.put("pins", JSON.stringify(pins));
}
