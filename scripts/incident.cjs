const { execFileSync } = require("child_process"),
  fs = require("fs");
const { run } = require("./load.cjs");
const docker = (...args) =>
  execFileSync("docker", ["compose", ...args], { stdio: "inherit" });
async function change(up) {
  if (!up) {
    docker("stop", "west");
    await new Promise((r) => setTimeout(r, 25000));
    const alerts = await (
      await fetch("http://127.0.0.1:9090/api/v1/alerts")
    ).json();
    fs.writeFileSync("evidence/alerts.json", JSON.stringify(alerts, null, 2));
    console.log(
      "ReplicaLost firing",
      alerts.data.alerts.some(
        (x) => x.labels.alertname === "ReplicaLost" && x.state === "firing",
      ),
    );
  } else {
    docker("up", "-d", "--no-build", "--wait", "west");
    docker("exec", "-T", "edge", "nginx", "-s", "reload");
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}
async function main() {
  if (process.env.BASE_URL !== "http://127.0.0.1:8080")
    throw Error("Use only the local examination stack on 8080");
  await run("docker-healthy");
  try {
    await run("docker-interrupted", change);
  } catch (e) {
    await change(true);
    throw e;
  }
  const nodes = new Set();
  for (let i = 0; i < 12; i++)
    nodes.add(
      (await fetch(process.env.BASE_URL + "/health")).headers.get("x-node"),
    );
  console.log("Recovered", ...nodes);
  if (nodes.size !== 2) throw Error("Missing replica");
}
main();
