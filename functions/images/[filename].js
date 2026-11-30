export async function onRequestGet({ env, params }) {
  const filename = String(params.filename || "");
  const match = filename.match(/^([a-zA-Z0-9\-]+)\.jpg$/);
  if (!match || !env.BOARD_KV) {
    return new Response("Not Found", { status: 404 });
  }

  const id = match[1];
  const imgBuffer = await env.BOARD_KV.get(`img:${id}`, "arrayBuffer");
  if (!imgBuffer) {
    return new Response("Not Found", { status: 404 });
  }

  return new Response(imgBuffer, {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
