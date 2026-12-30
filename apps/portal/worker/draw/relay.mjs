// Keep existing receipts, signing keys, role checks and records in one registry.
const registry = "https://draw-verify.hayahoyeho.chatgpt.site";
const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
};
const fail = (status, error) => Response.json({ error }, { status, headers });

export async function drawApi(request) {
  const { pathname } = new URL(request.url);
  const path = pathname.slice("/api/draw/".length);
  const read = /^(?:config|status|drand-status|history|(?:record|beacon)\/[a-fA-F0-9]{18})$/.test(path);
  const write = /^(?:plan|approve|run|issue|revoke)$/.test(path);
  if (!pathname.startsWith("/api/draw/") || (!read && !write)) return fail(404, "확인코드 또는 요청 경로를 확인하세요.");
  if (request.method !== (write ? "POST" : "GET")) return fail(405, "허용되지 않는 요청입니다.");

  // Never forward browser cookies, arbitrary request headers, URL parameters, or redirects.
  const upstream = new Headers({ Accept: "application/json" });
  if (write || path === "history") {
    if (write && request.headers.get("Origin") !== "https://00ai.kr") return fail(403, "00ai.kr에서 요청하세요.");
    const token = request.headers.get("X-Draw-Token");
    if (!token) return fail(401, "담당자 또는 승인자 토큰을 입력하세요.");
    upstream.set("X-Draw-Token", token);
  }
  let body;
  if (write) {
    if (!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type") || "")) return fail(415, "JSON 형식으로 입력하세요.");
    const max = path === "issue" ? 17 * 1024 * 1024 : 65536;
    if (Number(request.headers.get("Content-Length")) > max) return fail(413, "요청 용량 초과");
    body = await request.arrayBuffer();
    if (body.byteLength > max) return fail(413, "요청 용량 초과");
    upstream.set("Content-Type", "application/json");
    upstream.set("Origin", registry);
  }
  try {
    const response = await fetch(registry + "/api/" + path, {
      method: request.method, headers: upstream, body, redirect: "error",
      signal: AbortSignal.timeout(22000), cache: "no-store",
    });
    if (!response.headers.get("Content-Type")?.includes("application/json")) throw Error("Non-JSON response");
    return new Response(response.body, { status: response.status, headers });
  } catch {
    return fail(502, "발급 서버에 연결하지 못했습니다. 기존 회차에서 다시 시도하세요.");
  }
}
