// Builds the four sites. Usage: node build.mjs [live|local] [--origins bank=URL,...]
// Each site gets its own copy of shared/ and runtime/, and the real address of the others.
import { execFileSync } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const root = import.meta.dirname;
const target = process.argv[2] || "live";
const config = JSON.parse(await readFile(path.join(root, "sites.config.json"), "utf8"));
const origins = config[target];
if (!origins) throw new Error("Use live or local.");
for (const url of Object.values(origins)) if (new URL(url).origin !== url) throw new Error(`Write ${url} as a bare origin, with no path.`);
const NETWORKS = { bank: "fernhill_savings", carrier: "larkline_mobile", "second-look": "second_look", office: "alder_tax_office" };
const words = {
  "%%BANK%%": origins.bank, "%%CARRIER%%": origins.carrier, "%%LOOK%%": origins["second-look"], "%%OFFICE%%": origins.office, "%%REPO%%": config.repo,
  "%%OFFICE_HOST%%": new URL(origins.office).host,
  "%%CARRIER_HOST%%": new URL(origins.carrier).host, "%%LOOK_HOST%%": new URL(origins["second-look"]).host,
  // Local builds use http, so their policy allows it.
  "%%LOCAL%%": target === "local" ? "http:" : "", "%%FRAMES%%": target === "local" ? "http:" : Object.values(origins).join(" "),
};

async function fill(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) await fill(file);
    else if (/\.(js|html|json|hocon)$/.test(entry.name)) {
      let text = await readFile(file, "utf8");
      for (const [mark, value] of Object.entries(words)) text = text.replaceAll(mark, value);
      const left = text.match(/%%[A-Z_]+%%/);
      if (left) throw new Error(`${file}: nothing fills ${left[0]}`);
      await writeFile(file, text);
    }
  }
}

const out = path.join(root, "dist", target);
await rm(out, { recursive: true, force: true });
for (const [site, network] of Object.entries(NETWORKS)) {
  const folder = path.join(out, site);
  await mkdir(folder, { recursive: true });
  await cp(path.join(root, "sites", site), folder, { recursive: true });
  await fill(folder);
  await cp(path.join(root, "shared"), path.join(folder, "shared"), { recursive: true });
  await cp(path.join(root, "runtime"), path.join(folder, "runtime"), { recursive: true });
  execFileSync(process.execPath, [path.join(root, "tools/scripts/build_network.mjs"), path.join(folder, `${network}.hocon`), "--manifest", path.join(folder, "agent-manifest.json")], { stdio: process.env.QUIET ? "pipe" : "inherit" });
  await writeFile(path.join(folder, "_headers"), ["/agent-manifest.json", `/${network}.network.json`, "/links.json", "/agent-mcp.json", "/.well-known/*"].map((p) => `${p}\n  Access-Control-Allow-Origin: *\n`).join("") + "/runtime/sandbox-worker.js\n  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'\n");
}
console.log(`Built ${Object.keys(NETWORKS).length} sites in ${path.relative(process.cwd(), out)}`);
