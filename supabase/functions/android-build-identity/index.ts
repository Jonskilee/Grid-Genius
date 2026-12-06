// Only the isolated signing job on the game's main branch may retrieve this key.
import { createRemoteJWKSet, jwtVerify } from "npm:jose@6.1.3";
const issuer = "https://token.actions.githubusercontent.com";
const keys = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks"));
const audience = "grid-genius-android-signing";
const repo = "Jonskilee/Grid-Genius";
const options = { headers: { "Cache-Control": "no-store" } };
Deno.serve(async request => {
  if (request.method !== "POST") return new Response(null,{status:405});
  try {
    const bearer = request.headers.get("Authorization") || "";
    if (!bearer.startsWith("Bearer ")) return new Response(null,{status:401});
    const {payload} = await jwtVerify(bearer.slice(7),keys,{
      issuer, audience, algorithms:["RS256"], requiredClaims:["exp","iat"], maxTokenAge:"6 minutes"
    });
    if (payload.repository_id !== "1485607581" || payload.repository_owner_id !== "51085544" ||
        payload.repository !== repo || payload.ref !== "refs/heads/main" ||
        payload.workflow_ref !== repo + "/.github/workflows/android.yml@refs/heads/main" ||
        !["push","workflow_dispatch"].includes(String(payload.event_name)))
      return new Response(null,{status:403});
  } catch { return new Response(null,{status:401}); }
  try {
    const candidate = await request.text();
    if (candidate.length > 18000 || (candidate && !/^[A-Za-z0-9+/=]+$/.test(candidate)))
      return new Response(null,{status:400});
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const response = await fetch(Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/android_signing_bundle",{
      method:"POST",headers:{apikey:key,Authorization:"Bearer " + key,"Content-Type":"application/json"},
      body:JSON.stringify({candidate:candidate || null})
    });
    if (!response.ok) return new Response(null,{status:503});
    return new Response(await response.json(),options);
  } catch { return new Response(null,{status:503}); }
});
