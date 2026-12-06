// This endpoint provisions game identities only. Supabase Auth handles sign-in and sessions.
const origin = Deno.env.get("SUPABASE_URL")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const adminHeaders = { apikey: service, Authorization: "Bearer " + service, "Content-Type": "application/json" };
const encoder = new TextEncoder();
const bucketKey = crypto.subtle.importKey("raw", encoder.encode(service), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
function reply(status: number) {
  return new Response(null, { status, headers });
}
Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return reply(204);
  if (request.method !== "POST") return reply(405);
  if (!request.body) return reply(400);
  const reader = request.body.getReader();
  const bytes: number[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (bytes.length + value.length > 1024) { await reader.cancel(); return reply(413); }
      bytes.push(...value);
    }
    const { account, password } = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes)));
    if (typeof account !== "string" || !/^[0-9a-f]{40}$/.test(account) ||
        typeof password !== "string" || !/^[0-9a-f]{64}$/.test(password)) return reply(400);
    const network = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "shared";
    const digest = await crypto.subtle.sign("HMAC", await bucketKey, encoder.encode(network));
    const bucket = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    const slot = await fetch(origin + "/rest/v1/rpc/grid_registration_slot", {
      method: "POST", headers: adminHeaders, body: JSON.stringify({ p_bucket: bucket }),
    });
    if (!slot.ok) return reply(503);
    if (await slot.json() !== true) return reply(429);
    const created = await fetch(origin + "/auth/v1/admin/users", {
      method: "POST", headers: adminHeaders,
      body: JSON.stringify({ email: account + "@players.invalid", password, email_confirm: true }),
    });
    if (created.ok) return reply(204);
    const error = await created.json();
    // Retrying registration never changes an existing account's password.
    return reply(error.code === "email_exists" || error.code === "user_already_exists" ? 204 : 503);
  } catch (error) {
    return reply(error instanceof SyntaxError ? 400 : 503);
  }
});
