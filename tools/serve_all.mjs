// Serves the four local sites on four origins, as browsers see four separate sites.
import { spawn } from "node:child_process";
import path from "node:path";
const root = path.join(import.meta.dirname, "..");
const sites = [["bank", "127.0.0.1", "8080", "127.0.0.1"], ["carrier", "127.0.0.1", "8081", "localhost"], ["second-look", "127.0.0.1", "8083", "localhost"], ["office", "127.0.0.1", "8084", "localhost"]];
const running = sites.map(([site, host, port, openAs]) => spawn(process.execPath, [path.join(root, "tools/scripts/serve_site.mjs"), path.join(root, "dist/local", site), "--host", host, "--port", port, ...(openAs ? ["--open-as", openAs] : [])], { stdio: "inherit" }));
const stop = () => { for (const child of running) child.kill(); };
process.on("SIGINT", stop); process.on("SIGTERM", stop);
