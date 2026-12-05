import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const DEFAULT_ADMIN_EMAIL = "epicmaster2149@gmail.com";

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return email;
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}${"*".repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getHttpsOrigin(urlStr?: string): string | null {
  if (!urlStr) return null;
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol === "https:") return parsed.origin;
  } catch {
    // ignore invalid URL
  }
  return null;
}

function buildResetEmailHtml(
  username: string,
  actionUrl: string,
  isAdminCopy: boolean,
  publicOrigin: string | null
): string {
  const safeUser = escapeHtml(username);
  const safeUrl = escapeHtml(actionUrl);
  const headerBrand = publicOrigin
    ? `<img src="${escapeHtml(publicOrigin)}/logo-nav.png" alt="Beyond The Frame" width="140" style="display:block;margin:0 auto;max-width:140px;height:auto;" />`
    : `<div style="font-size:13px;font-weight:800;letter-spacing:0.18em;text-transform:uppercase;color:#ffc300;">Beyond The Frame</div>
       <div style="font-size:11px;color:#94a3b8;margin-top:4px;">Photography Contest</div>`;

  const messageHtml = isAdminCopy
    ? `<tr>
         <td style="padding:24px 0 12px;">
           <h1 style="margin:0;font-size:20px;font-weight:800;color:#ffffff;line-height:1.3;">Password Reset Request for @${safeUser}</h1>
         </td>
       </tr>
       <tr>
         <td style="padding-bottom:20px;font-size:15px;line-height:1.65;color:#cbd5e1;">
           The contestant <strong>@${safeUser}</strong> requested a password reset and does not have a personal email linked to their account. Share the secure reset link below with them after verifying their identity:
         </td>
       </tr>
       <tr>
         <td style="padding-bottom:24px;font-size:15px;line-height:1.65;color:#cbd5e1;">
           <a href="${safeUrl}" style="color:#ffc300;font-weight:700;text-decoration:underline;">Click here to reset it</a>
         </td>
       </tr>`
    : `<tr>
         <td style="padding:24px 0 16px;font-size:15px;line-height:1.65;color:#cbd5e1;">
           Hello,<br />
           This is your beloved bot from <strong style="color:#ffffff;">Beyond The Frame</strong> photography contest.<br />
           It seems like you have forgotten your password.
         </td>
       </tr>
       <tr>
         <td style="padding-bottom:20px;font-size:15px;line-height:1.65;color:#cbd5e1;">
           <a href="${safeUrl}" style="color:#ffc300;font-weight:700;text-decoration:underline;">Click here to reset it</a>, if you don't trust it then just contact the admin.
         </td>
       </tr>
       <tr>
         <td style="padding-bottom:24px;font-size:15px;line-height:1.65;color:#cbd5e1;">
           Thankyou
         </td>
       </tr>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Beyond The Frame — Password Reset</title>
</head>
<body style="margin:0;padding:0;background-color:#000814;font-family:'Plus Jakarta Sans',Arial,sans-serif;color:#ffffff;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#000814;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#0f1622;border:1px solid #243247;border-radius:16px;padding:32px 28px;">
          <tr>
            <td align="center" style="padding-bottom:20px;border-bottom:1px solid #243247;">
              ${headerBrand}
            </td>
          </tr>
          ${messageHtml}
          <tr>
            <td style="font-size:12px;line-height:1.5;color:#94a3b8;word-break:break-all;border-top:1px solid #243247;padding-top:18px;">
              If the link doesn't work, copy and paste this URL into your browser:<br />
              <a href="${safeUrl}" style="color:#ffc300;text-decoration:underline;">${safeUrl}</a>
            </td>
          </tr>
          <tr>
            <td style="padding-top:14px;font-size:12px;color:#64748b;">
              Sent by Beyond The Frame Photography Contest.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendViaResend(opts: {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  html: string;
}): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${opts.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: opts.from,
      to: [opts.to],
      subject: opts.subject,
      html: opts.html,
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    return { ok: false, error: errText };
  }
  return { ok: true };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { username, redirectTo } = await req.json();
    const cleanInput = typeof username === "string" ? username.trim() : "";

    if (!cleanInput) {
      return new Response(
        JSON.stringify({ error: "Username or email is required." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Strip any URL fragment (#...) from redirectTo so Supabase recovery tokens parse cleanly
    const cleanRedirect = typeof redirectTo === "string" && redirectTo.trim()
      ? redirectTo.trim().split("#")[0]
      : undefined;
    const publicOrigin = getHttpsOrigin(cleanRedirect);

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const escaped = cleanInput.replace(/[%_\\]/g, "\\$&");
    let profile: { id: string; username: string; email: string } | undefined;

    const { data: usernameCandidates, error: profileErr } = await supabaseAdmin
      .from("profiles")
      .select("id, username, email")
      .ilike("username", escaped)
      .limit(5);

    if (profileErr) throw profileErr;

    profile = (usernameCandidates ?? []).find(
      (p) => p.username.toLowerCase() === cleanInput.toLowerCase()
    );

    if (!profile && cleanInput.includes("@")) {
      const { data: emailCandidates, error: emailErr } = await supabaseAdmin
        .from("profiles")
        .select("id, username, email")
        .ilike("email", escaped)
        .limit(5);

      if (emailErr) throw emailErr;

      profile = (emailCandidates ?? []).find(
        (p) => p.email.toLowerCase() === cleanInput.toLowerCase()
      );
    }

    if (!profile) {
      return new Response(
        JSON.stringify({ error: "Account not found. Please check your username or email." }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const hasRealEmail = Boolean(
      profile.email && !profile.email.endsWith("@contest.local")
    );

    const resendApiKey = Deno.env.get("RESEND_API_KEY") ?? "";
    const adminEmail = Deno.env.get("ADMIN_EMAIL") || DEFAULT_ADMIN_EMAIL;
    const fromEmail = Deno.env.get("FROM_EMAIL") || "Beyond The Frame <onboarding@resend.dev>";

    let generatedResetLink: string | null = null;
    let emailSentByFunction = false;
    let adminNotifiedByEmail = false;

    if (hasRealEmail) {
      if (resendApiKey) {
        const { data: linkData, error: linkErr } =
          await supabaseAdmin.auth.admin.generateLink({
            type: "recovery",
            email: profile.email,
            options: cleanRedirect ? { redirectTo: cleanRedirect } : undefined,
          });
        if (linkErr) throw linkErr;

        const actionLink = linkData?.properties?.action_link;
        if (actionLink) {
          const mailRes = await sendViaResend({
            apiKey: resendApiKey,
            from: fromEmail,
            to: profile.email,
            subject: "Reset Your Password — Beyond The Frame",
            html: buildResetEmailHtml(profile.username, actionLink, false, publicOrigin),
          });
          if (mailRes.ok) {
            emailSentByFunction = true;
          }
        }
      }
    } else {
      const { data: linkData, error: linkErr } =
        await supabaseAdmin.auth.admin.generateLink({
          type: "recovery",
          email: profile.email,
          options: cleanRedirect ? { redirectTo: cleanRedirect } : undefined,
        });

      if (linkErr) throw linkErr;

      generatedResetLink = linkData?.properties?.action_link ?? null;

      if (resendApiKey && generatedResetLink) {
        const mailRes = await sendViaResend({
          apiKey: resendApiKey,
          from: fromEmail,
          to: adminEmail,
          subject: `[Beyond The Frame] Password Reset Request: @${profile.username}`,
          html: buildResetEmailHtml(profile.username, generatedResetLink, true, publicOrigin),
        });
        if (mailRes.ok) {
          adminNotifiedByEmail = true;
        }
      }
    }

    const { error: insertErr } = await supabaseAdmin
      .from("password_reset_requests")
      .insert({
        user_id: profile.id,
        username: profile.username,
        user_email: profile.email,
        has_real_email: hasRealEmail,
        reset_link: hasRealEmail ? null : generatedResetLink,
      });

    if (insertErr) throw insertErr;

    return new Response(
      JSON.stringify({
        success: true,
        hasRealEmail,
        emailSentByFunction,
        adminNotifiedByEmail,
        adminEmail: hasRealEmail ? null : adminEmail,
        email: hasRealEmail && !emailSentByFunction ? profile.email : null,
        maskedEmail: hasRealEmail ? maskEmail(profile.email) : null,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal error";
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
