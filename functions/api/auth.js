import { createAdminToken, getBoardConfig, jsonResponse } from "../_shared.js";

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json();
    const pin = String(body?.pin || "");
    const cfg = getBoardConfig(env);

    if (/^\d{4}$/.test(pin) && pin === cfg.adminPin) {
      const token = await createAdminToken(env);
      return jsonResponse({ ok: true, token });
    }
    return jsonResponse({ ok: false, error: "Kata laluan 4 digit tidak tepat" }, 401);
  } catch {
    return jsonResponse({ ok: false, error: "Permintaan tidak sah" }, 400);
  }
}
