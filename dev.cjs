const fs = require("node:fs")
const path = require("node:path")
const { execSync } = require("node:child_process")
const http = require("node:http")

if (!fs.existsSync(path.join(__dirname, "builder/dist/editor.html"))) {
  execSync("npx vite build --config builder/vite.config.ts", { stdio: "inherit" })
}

const handler = require("./server.cjs")

const port = Number(process.env.PORT) || 3921

http.createServer((req, res) => handler(req, res)).listen(port, "127.0.0.1", () => {
  console.log(`CPEXA website listening on 127.0.0.1:${port}`)
})
