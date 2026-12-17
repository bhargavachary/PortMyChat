import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const releaseDir = path.join(root, "release");
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const folderName = `${pkg.name}-v${pkg.version}`;
const zipPath = path.join(releaseDir, `${folderName}.zip`);

execFileSync("node", [path.join(root, "scripts/check.mjs")], { cwd: root, stdio: "inherit" });

fs.mkdirSync(releaseDir, { recursive: true });
const stagingParent = fs.mkdtempSync(path.join(releaseDir, ".stage-"));
const stagingDir = path.join(stagingParent, folderName);

try {
  fs.mkdirSync(stagingDir, { recursive: true });
  for (const item of ["manifest.json", "LICENSE", "PRIVACY.md", "icons", "src"]) {
    fs.cpSync(path.join(root, item), path.join(stagingDir, item), { recursive: true });
  }
  fs.rmSync(zipPath, { force: true });
  execFileSync("zip", ["-rq", zipPath, folderName, "-x", "*.DS_Store"], {
    cwd: stagingParent,
    stdio: "inherit",
  });
} finally {
  fs.rmSync(stagingParent, { recursive: true, force: true });
}

console.log(`Packaged Milestone A alpha archive: ${zipPath}`);
