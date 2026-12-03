import { createRoot } from "react-dom/client"
import { PageView, type LivePage } from "./page-view"
import "./styles.css"

const holder = document.getElementById("page-data")
const root = document.getElementById("page")
const page = JSON.parse(holder?.textContent || "{}") as LivePage
if (root && page.content) createRoot(root).render(<PageView page={page} />)
