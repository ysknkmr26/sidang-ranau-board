import { checkShareKey, getBoardConfig, jsonResponse } from "../_shared.js";

export async function onRequestGet({ request, env }) {
  if (!checkShareKey(request, env)) {
    return jsonResponse({ error: "Pautan ahli diperlukan" }, 403);
  }
  const cfg = getBoardConfig(env);
  return jsonResponse({
    boardTitle: cfg.boardTitle,
    requireShareKey: cfg.requireShareKey,
  });
}
