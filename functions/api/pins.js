import { checkShareKey, getPins, jsonResponse, savePins, verifyAdminToken } from "../_shared.js";

function formatMalaysiaDate() {
  const now = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const hh = String(now.getUTCHours()).padStart(2, "0");
  const mm = String(now.getUTCMinutes()).padStart(2, "0");
  return `${y}/${m}/${d} ${hh}:${mm}`;
}

function base64ToUint8Array(b64) {
  const binStr = atob(b64);
  const len = binStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

export async function onRequestGet({ request, env }) {
  if (!checkShareKey(request, env)) {
    return jsonResponse({ error: "Pautan ahli diperlukan" }, 403);
  }
  const pins = await getPins(env);
  return jsonResponse(pins);
}

export async function onRequestPost({ request, env }) {
  if (!(await verifyAdminToken(request, env))) {
    return jsonResponse({ error: "Pengesahan admin diperlukan" }, 401);
  }
  if (!env.BOARD_KV) {
    return jsonResponse({ error: "BOARD_KV belum dikonfigurasi" }, 500);
  }

  try {
    const data = await request.json();
    let b64 = String(data?.imageBase64 || "");
    if (b64.startsWith("data:image/jpeg;base64,")) {
      b64 = b64.slice("data:image/jpeg;base64,".length);
    } else if (/^data:[^;]+;base64,/.test(b64)) {
      return jsonResponse({ error: "Hanya gambar format JPEG (.jpg / .jpeg) dibenarkan" }, 400);
    }

    const bytes = base64ToUint8Array(b64);
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
      return jsonResponse({ error: "Hanya gambar format JPEG (.jpg / .jpeg) dibenarkan" }, 400);
    }
    if (bytes.length > 15728640) {
      return jsonResponse({ error: "Saiz gambar mestilah 15MB ke bawah" }, 400);
    }

    const id = `${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
    const fileName = `${id}.jpg`;

    await env.BOARD_KV.put(`img:${id}`, bytes.buffer);

    const pins = await getPins(env);
    const newPin = {
      id,
      imageUrl: `/images/${fileName}`,
      title: data.title ? String(data.title) : "",
      x: data.x != null ? Number(data.x) : 8,
      y: data.y != null ? Number(data.y) : 8,
      width: data.width != null ? Number(data.width) : 300,
      pinColor: data.pinColor ? String(data.pinColor) : "red",
      rotation: data.rotation != null ? Number(data.rotation) : 0,
      createdAt: formatMalaysiaDate(),
    };
    pins.push(newPin);
    await savePins(env, pins);

    return jsonResponse(newPin, 201);
  } catch {
    return jsonResponse({ error: "Ralat memproses muat naik" }, 400);
  }
}
