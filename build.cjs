const fs = require("node:fs")
const { execSync } = require("node:child_process")

execSync("npx vite build --config builder/vite.config.ts", { stdio: "inherit" })

const output = ".vercel/output"
const fn = output + "/functions/site.func"
fs.rmSync(output, { recursive: true, force: true })
fs.mkdirSync(fn, { recursive: true })
fs.copyFileSync("server.cjs", fn + "/index.js")
fs.copyFileSync("ask.cjs", fn + "/ask.cjs")
fs.copyFileSync("account.cjs", fn + "/account.cjs")
fs.copyFileSync("billing.cjs", fn + "/billing.cjs")
fs.copyFileSync("rates.cjs", fn + "/rates.cjs")
fs.copyFileSync("contact.cjs", fn + "/contact.cjs")
fs.copyFileSync("events.cjs", fn + "/events.cjs")
fs.copyFileSync("staff.cjs", fn + "/staff.cjs")
fs.copyFileSync("workspace.cjs", fn + "/workspace.cjs")
fs.copyFileSync("pages.cjs", fn + "/pages.cjs")
fs.copyFileSync("member.cjs", fn + "/member.cjs")
fs.copyFileSync("member-live.mjs", fn + "/member-live.mjs")
fs.cpSync("builder/dist", fn + "/builder/dist", { recursive: true })
fs.cpSync("builder/example-page.json", fn + "/builder/example-page.json")
fs.cpSync("builder/site-pages.json", fn + "/builder/site-pages.json")
fs.mkdirSync(fn + "/builder/src", { recursive: true })
fs.copyFileSync("builder/src/protected-routes.json", fn + "/builder/src/protected-routes.json")
fs.copyFileSync("faqs.json", fn + "/faqs.json")
fs.copyFileSync("site.html", fn + "/site.html")
fs.copyFileSync("favicon.ico", fn + "/favicon.ico")
fs.copyFileSync("favicon.png", fn + "/favicon.png")
fs.copyFileSync("hero-motion.mjs", fn + "/hero-motion.mjs")
fs.copyFileSync("interact-motion.mjs", fn + "/interact-motion.mjs")
const runtimeEnv = {}
for (const name of ["OPENAI_API_KEY", "OPENAI_MODEL", "CPEXA_PERSON_EMAIL", "ASK_GUARD_SECRET", "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "STRIPE_SECRET_KEY", "STRIPE_PRICE_ID", "STRIPE_COUPON_ID", "STRIPE_WEBHOOK_SECRET", "RESEND_API_KEY", "RESEND_FROM", "TICKETTAILOR_API_KEY", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_STREAM_TOKEN", "STAFF_ACCESS", "DROPBOX_ACCESS_TOKEN"]) {
  let value = String(process.env[name] || "").trim()
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1).trim()
  }
  if (name === "SUPABASE_URL") value = value.replace(/\/$/, "")
  if (value) runtimeEnv[name] = value
}
fs.writeFileSync(
  fn + "/.vc-config.json",
  JSON.stringify({
    runtime: "nodejs22.x",
    handler: "index.js",
    launcherType: "Nodejs",
    shouldAddHelpers: true,
    environment: runtimeEnv,
  }),
)
fs.writeFileSync(
  output + "/config.json",
  JSON.stringify({ version: 3, routes: [{ src: "/(.*)", dest: "/site" }] }),
)
