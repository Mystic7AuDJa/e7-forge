// Refreshes the bundled hero and artifact data from the RexQian fork.
// Usage: npm run data:refresh            (newest version tag)
//        npm run data:refresh -- v1.12.10-offline
// Writes data/herodata.json, data/artifactdata.json and data/game-data.json,
// trimmed to the fields E7 Forge reads. Refuses data with fewer heroes than the bundled set.
import fs from "node:fs";
import path from "node:path";
import { checkUpdate, DATA_REPO, dataFileUrl, looksLikeHerodata, newestTags, slimArtifacts, slimHerodata } from "../src/engine/gameData";

const dataDir = "data";
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8"));
const getJson = async (url: string) => {
  const res = await fetch(url, { headers: { "User-Agent": "e7-forge-build" } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
};

let tag = process.argv[2];
if (!tag) {
  const tags = (await getJson(`https://api.github.com/repos/${DATA_REPO}/tags?per_page=100`)) as { name: string }[];
  [tag] = newestTags(tags.map((t) => t.name), 1);
  if (!tag) throw new Error("No version tags found");
}

const rawHeroes = await getJson(dataFileUrl(tag, "herodata.json"));
if (!looksLikeHerodata(rawHeroes)) throw new Error(`${tag} herodata.json doesn't look like hero data`);
const heroes = slimHerodata(rawHeroes);
const artifacts = slimArtifacts(await getJson(dataFileUrl(tag, "artifactdata.json")));

const current = slimHerodata(read("herodata.json"));
const check = checkUpdate(current, heroes, tag);
if (!check.ok && !check.same) throw new Error(check.message);
const oldArtifacts = read("artifactdata.json");
if (Object.keys(artifacts).length < Object.keys(oldArtifacts).length) throw new Error(`${tag} has fewer artifacts than the bundled list`);

fs.writeFileSync(path.join(dataDir, "herodata.json"), JSON.stringify(heroes));
fs.writeFileSync(path.join(dataDir, "artifactdata.json"), JSON.stringify(artifacts));
fs.writeFileSync(path.join(dataDir, "game-data.json"), JSON.stringify({
  source: `RexQian fork ${tag}`, tag, heroes: Object.keys(heroes).length, artifacts: Object.keys(artifacts).length, refreshed: new Date().toISOString().slice(0, 10),
}, null, 1) + "\n");

const newArtifacts = Object.keys(artifacts).filter((k) => !(k in oldArtifacts));
console.log(`${tag}: ${Object.keys(heroes).length} heroes, ${Object.keys(artifacts).length} artifacts.`);
if (check.ok) console.log(`New heroes: ${check.added.join(", ") || "none"}. Changed: ${check.changed}. Removed: ${check.removed.join(", ") || "none"}.`);
if (newArtifacts.length) console.log(`New artifacts: ${newArtifacts.join(", ")}`);
console.log("New heroes have no role tags or imprint data yet; run Fetch missing role tags in the app, or scripts/build-tags.ts.");
