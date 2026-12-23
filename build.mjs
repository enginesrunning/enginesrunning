// Generates README.md and the animated banner from profile.json.
// Runs in GitHub Actions, or locally: node build.mjs <github-username>
import { mkdir, readFile, writeFile } from "node:fs/promises";

const config = JSON.parse(await readFile("profile.json", "utf8"));
const username = process.argv[2] || process.env.GITHUB_REPOSITORY_OWNER;
if (!username) throw new Error("Usage: node build.mjs <github-username>");

const esc = (value) =>
  String(value ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ---------- GitHub data ----------

async function github(path) {
  const headers = { Accept: "application/vnd.github+json", "User-Agent": username };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com${path}`, { headers });
  // Stop here on failure, so a bad response never overwrites a good README.
  if (!res.ok) throw new Error(`GitHub API ${path}: ${res.status} ${res.statusText}`);
  return res.json();
}

function pickProjects(repos) {
  const own = repos.filter((r) => !r.private && r.name.toLowerCase() !== username.toLowerCase());
  if (config.featured?.length) {
    return config.featured.map((name) => {
      const repo = own.find((r) => r.name.toLowerCase() === name.toLowerCase());
      if (!repo) console.warn(`Featured repo not found: ${name}`);
      return repo;
    }).filter(Boolean);
  }
  return own.filter((r) => !r.fork && !r.archived).slice(0, config.maxProjects ?? 4);
}

// ---------- Animated banner ----------

const themes = {
  dark: { text: "#e6edf3", muted: "#9da7b3", signal: "#f2a93b", net: "#4cc9b0", node: "#17433c" },
  light: { text: "#1f2328", muted: "#59636e", signal: "#b86200", net: "#0b7d68", node: "#d3efe8" },
};

const MID = 250;

// Two mirrored lines, like CAN-High and CAN-Low on a car's data bus.
// A 0 drives the lines apart and a 1 lets them meet. The bits spell "AI" in ASCII.
function busPath(direction) {
  const bits = [..."AI"].map((c) => c.charCodeAt(0).toString(2).padStart(8, "0")).join("");
  const width = 27;
  const slope = 5;
  let x = 44;
  let y = MID;
  let d = `M0 ${MID}H${x}`;
  for (const bit of `0${bits}`) {
    const next = bit === "0" ? MID - direction * 36 : MID;
    if (next !== y) d += `L${x + slope} ${next}`;
    x += width;
    d += `H${x}`;
    y = next;
  }
  if (y !== MID) d += `L${x + slope} ${MID}`;
  return `${d}H560`;
}

function banner(name, theme) {
  const c = themes[theme];
  const fit = (text, max) => Math.min(max, Math.floor(960 / (Math.max(text.length, 1) * 0.56)));

  const layers = [[660, 4], [770, 6], [880, 5], [972, 2]].map(([x, count]) =>
    Array.from({ length: count }, (_, i) => [x, MID + (i - (count - 1) / 2) * 31]));

  const edges = [];
  for (const [x, y] of layers[0]) {
    edges.push({ stage: 1, weight: 0.8, d: `M560 ${MID}C610 ${MID} 610 ${y} ${x} ${y}` });
  }
  for (let l = 0; l < layers.length - 1; l++) {
    layers[l].forEach(([x1, y1], i) => layers[l + 1].forEach(([x2, y2], j) => {
      const weight = 0.16 + (((i * 7 + j * 5 + l * 3) % 9) / 9) * 0.5; // stable, varied "weights"
      edges.push({ stage: l + 2, weight, d: `M${x1} ${y1}L${x2} ${y2}` });
    }));
  }

  const edgeLines = edges.map((e) => `<path d="${e.d}" stroke-opacity="${e.weight.toFixed(2)}"/>`).join("");
  const edgePulses = edges.filter((e) => e.weight > 0.35)
    .map((e) => `<path class="p s${e.stage}" pathLength="1" d="${e.d}"/>`).join("");
  const nodes = layers.map((layer, l) =>
    layer.map(([x, y]) => `<circle class="n n${l + 1}" cx="${x}" cy="${y}" r="9"/>`).join("")).join("");

  // One 5 s loop: signal crosses the bus, then moves through the network layer by layer.
  const stages = [[45, 54], [54, 64], [64, 74], [74, 82]];
  const pulseCss = stages.map(([from, to], i) =>
    `.s${i + 1}{animation-name:s${i + 1}}@keyframes s${i + 1}{0%,${from}%{stroke-dashoffset:.3}${to}%,100%{stroke-dashoffset:-1}}`).join("");
  const nodeCss = stages.map(([, to], i) =>
    `.n${i + 1}{animation-name:n${i + 1}}@keyframes n${i + 1}{0%,${to - 2}%{fill:${c.node}}${to}%{fill:${c.net}}${Math.min(to + 14, 99)}%,100%{fill:${c.node}}}`).join("");

  const bus = [1, -1].map(busPath);
  const past = [config.past?.label, config.past?.detail].filter(Boolean).join(", ");
  const present = [config.present?.label, config.present?.detail].filter(Boolean).join(", ");
  const title = `${name}. ${config.headline}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 390" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>
<style>
text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif}
.p{stroke-dasharray:.3 3;stroke-dashoffset:.3;animation:5s linear infinite}
.n{animation:5s linear infinite}
.bus{stroke-dasharray:.12 3;stroke-dashoffset:.12;animation-name:bus}
@keyframes bus{0%{stroke-dashoffset:.12}45%,100%{stroke-dashoffset:-1}}
${pulseCss}
${nodeCss}
@media (prefers-reduced-motion:reduce){.p,.n{animation:none}}
</style>
<text x="4" y="66" font-size="${fit(name, 62)}" font-weight="700" fill="${c.text}">${esc(name)}</text>
<text x="4" y="114" font-size="${fit(config.headline, 30)}" fill="${c.muted}">${esc(config.headline)}</text>
<g fill="none" stroke-linejoin="round">
<g stroke="${c.signal}" stroke-width="2.5" stroke-opacity=".5">${bus.map((d) => `<path d="${d}"/>`).join("")}</g>
<g stroke="${c.net}" stroke-width="1.6">${edgeLines}</g>
<g stroke="${c.signal}" stroke-width="4.5">${bus.map((d) => `<path class="p bus" pathLength="1" d="${d}"/>`).join("")}</g>
<g stroke="${c.net}" stroke-width="3">${edgePulses}</g>
</g>
<g fill="${c.node}" stroke="${c.net}" stroke-width="2.5">${nodes}</g>
<text x="4" y="376" font-size="24" font-weight="600" fill="${c.signal}">${esc(past)}</text>
<text x="996" y="376" font-size="24" font-weight="600" text-anchor="end" fill="${c.net}">${esc(present)}</text>
</svg>
`;
}

// ---------- README ----------

function projectCards(projects) {
  const cell = (r) => {
    const meta = [r.language, r.stargazers_count ? `★ ${r.stargazers_count}` : ""].filter(Boolean).map(esc).join(" · ");
    return `<td width="50%" valign="top"><b><a href="${esc(r.html_url)}">${esc(r.name)}</a></b>` +
      (r.description ? `<br>${esc(r.description)}` : "") + (meta ? `<br><sub>${meta}</sub>` : "") + "</td>";
  };
  const rows = [];
  for (let i = 0; i < projects.length; i += 2) {
    rows.push(`<tr>\n${projects.slice(i, i + 2).map(cell).join("\n")}\n</tr>`);
  }
  return `<table>\n${rows.join("\n")}\n</table>`;
}

function readme(name, projects) {
  const out = [
    "<!-- Generated by build.mjs. Edit profile.json instead of this file. -->",
    `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/banner-dark.svg">
  <img alt="${esc(`${name}. ${config.headline}`)}" src="assets/banner-light.svg" width="100%">
</picture>`,
    esc(config.intro),
  ];

  const links = Object.entries(config.links ?? {}).filter(([, url]) => url)
    .map(([label, url]) => `[${label}](${/^[^\s/:]+@[^\s/]+$/.test(url) ? `mailto:${url}` : url})`);
  if (links.length) out.push(links.join(" · "));

  if (config.experience?.length) {
    out.push("### Experience");
    for (const job of config.experience) {
      const heading = `**${esc([job.role, job.where].filter(Boolean).join(", "))}**${job.when ? ` · ${esc(job.when)}` : ""}`;
      out.push(heading, (job.details ?? []).map((d) => `- ${esc(d)}`).join("\n"));
    }
  }

  if (projects.length) out.push("### Projects", projectCards(projects));

  const stack = Object.entries(config.stack ?? {}).filter(([, items]) => items.length);
  if (stack.length) {
    out.push("### Tools", stack.map(([group, items]) =>
      `- **${esc(group)}:** ${items.map((i) => `\`${i}\``).join(" ")}`).join("\n"));
  }
  return `${out.filter(Boolean).join("\n\n")}\n`;
}

// ---------- Run ----------

const [user, repos] = await Promise.all([
  github(`/users/${username}`),
  github(`/users/${username}/repos?per_page=100&sort=pushed`),
]);
const name = config.name || user.name || user.login;
const projects = pickProjects(repos);

await mkdir("assets", { recursive: true });
await Promise.all([
  writeFile("assets/banner-dark.svg", banner(name, "dark")),
  writeFile("assets/banner-light.svg", banner(name, "light")),
  writeFile("README.md", readme(name, projects)),
]);
console.log(`Built profile for ${name} with ${projects.length} project(s).`);
