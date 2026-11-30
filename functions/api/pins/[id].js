import { getPins, jsonResponse, savePins, verifyAdminToken } from "../../_shared.js";

export async function onRequestPatch({ request, env, params }) {
  if (!(await verifyAdminToken(request, env))) {
    return jsonResponse({ error: "Pengesahan admin diperlukan" }, 401);
  }

  const targetId = String(params.id || "");
  try {
    const patch = await request.json();
    const pins = await getPins(env);
    const target = pins.find((p) => p.id === targetId);
    if (!target) {
      return jsonResponse({ error: "Notis tidak dijumpai" }, 404);
    }

    if (patch.x != null) target.x = Number(patch.x);
    if (patch.y != null) target.y = Number(patch.y);
    if (patch.width != null) target.width = Number(patch.width);
    if (patch.title != null) target.title = String(patch.title);
    if (patch.pinColor != null) target.pinColor = String(patch.pinColor);
    if (patch.rotation != null) target.rotation = Number(patch.rotation);

    await savePins(env, pins);
    return jsonResponse(target);
  } catch {
    return jsonResponse({ error: "Permintaan tidak sah" }, 400);
  }
}

export async function onRequestDelete({ request, env, params }) {
  if (!(await verifyAdminToken(request, env))) {
    return jsonResponse({ error: "Pengesahan admin diperlukan" }, 401);
  }

  const targetId = String(params.id || "");
  const pins = await getPins(env);
  const remaining = pins.filter((p) => p.id !== targetId);
  if (remaining.length === pins.length) {
    return jsonResponse({ error: "Notis tidak dijumpai" }, 404);
  }

  await savePins(env, remaining);
  if (env.BOARD_KV) {
    await env.BOARD_KV.delete(`img:${targetId}`);
  }
  return jsonResponse({ ok: true });
}
