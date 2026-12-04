import { getPins, jsonResponse, savePins, verifyAdminToken } from "../../_shared.js";

export async function onRequestPost({ request, env }) {
  if (!(await verifyAdminToken(request, env))) {
    return jsonResponse({ error: "Pengesahan admin diperlukan" }, 401);
  }

  try {
    const data = await request.json();
    const ids = Array.isArray(data?.ids) ? data.ids.map(String) : [];
    const pins = await getPins(env);
    const byId = new Map(pins.map((p) => [p.id, p]));
    const reordered = [];
    const seen = new Set();

    for (const id of ids) {
      if (byId.has(id) && !seen.has(id)) {
        seen.add(id);
        reordered.push(byId.get(id));
      }
    }
    for (const p of pins) {
      if (!seen.has(p.id)) {
        seen.add(p.id);
        reordered.push(p);
      }
    }

    await savePins(env, reordered);
    return jsonResponse({ ok: true });
  } catch {
    return jsonResponse({ error: "Permintaan tidak sah" }, 400);
  }
}
