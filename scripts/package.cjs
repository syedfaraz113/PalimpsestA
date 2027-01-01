// Only tracked files and explicit evidence are eligible. Never recurse into the project directory.
const fs = require("fs"),
  { execFileSync } = require("child_process"),
  crypto = require("crypto");
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const root = "exports/package/241934";
if (fs.existsSync(root))
  throw Error("Move exports/package/241934 aside before packaging again");
fs.mkdirSync(root, { recursive: true });
const list = git("ls-files").split("\n");
for (const name of [
  "docker-services.txt",
  "health.json",
  "alerts.json",
  "docker-healthy-load.json",
  "docker-interrupted-load.json",
  "grafana.png",
  "rollback.txt",
  "release.txt",
]) {
  if (fs.existsSync("evidence/" + name) && !list.includes("evidence/" + name))
    list.push("evidence/" + name);
}
for (const name of list) {
  if (
    /(^|\/)(\.env|node_modules|public|dist|\.git)(\/|$)|\.sqlite|\.pem$/.test(
      name,
    )
  )
    throw Error("Excluded " + name);
  fs.mkdirSync(require("path").dirname(root + "/" + name), { recursive: true });
  fs.copyFileSync(name, root + "/" + name);
}
git(
  "bundle",
  "create",
  root + "/history.bundle",
  "main",
  "feature/hearing",
  "starter",
  "rc-241934",
);
list.push("history.bundle");
fs.writeFileSync(
  root + "/MANIFEST.sha256",
  list
    .sort()
    .map(
      (n) =>
        crypto
          .createHash("sha256")
          .update(fs.readFileSync(root + "/" + n))
          .digest("hex") +
        "  " +
        n,
    )
    .join("\n") + "\n",
);
console.log(
  "Staged",
  list.length,
  "files. Review evidence before creating ZIP.",
);
