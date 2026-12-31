import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, dirname, resolve } from 'node:path';
import { frameworkSource } from './source.mjs';
import { renderMarkdown, renderNotes } from './markdown.mjs';
import { openExternalLinks } from './links.mjs';
import { loadRelease } from './release.mjs';
import { compareVersions, groupChanges, loadHistory, mentionsSigning, releaseKind, splitNotes, withoutWindowsSigning } from './history.mjs';

const root = resolve('.');
const { source, repo, sha, version } = await frameworkSource(root);
const out = resolve(root, 'dist');
if (!existsSync(resolve(source, 'README.md'))) throw new Error(`Builder Garage source not found: ${source}. Set BUILDER_GARAGE_SOURCE.`);
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const shortSha = sha.slice(0, 7);
const release = loadRelease(resolve(root, 'release.json'));
const releaseVersion = release.version;
const releaseUrl = `${repo}/releases/tag/${releaseVersion}`;
const releaseVerification = `${repo}/blob/${releaseVersion}/docs/release-verification.md`;
const hasMacPackages = release.assets.some(asset => asset.name.endsWith('.pkg'));
const macTrust = `Starting with <a href="${repo}/releases/tag/v0.4.0">v0.4.0</a>, macOS executables are Developer ID signed and Apple-notarized.${hasMacPackages ? ' The macOS installer packages in this release are also signed, notarized, and stapled.' : ''} See <a href="${releaseVerification}#macos-signature-and-notarization">how Gatekeeper verifies the signature and notarization</a>.`;
const releaseInfo = `<p><a href="/download/">Download garage ${releaseVersion}</a> for macOS, Linux, or Windows on amd64 and arm64. Prebuilt executables do not require Go.</p>
  <p>Verify the signed checksum manifest and your archive or package checksum before running or installing it; GitHub artifact attestations are also available. Follow <a href="${releaseVerification}">release verification and installation instructions ↗</a>.</p>
  <p class="callout">${macTrust}</p>`;
const text = p => readFileSync(resolve(source, p), 'utf8');
const goVersion = text('go.mod').match(/^go (\S+)$/m)?.[1];
if (!goVersion) throw new Error('Framework go.mod is missing its Go version.');
const sourceInstall = `git clone ${repo}.git\ncd builder-garage\ngit checkout ${sha}\n./install.sh\ngarage version`;
const installRequirements = `Requires Go ${goVersion} to build. The source installer supports macOS and Linux and installs to ~/.local/bin without changing PATH. A new install that would shadow another garage executable on PATH is refused unless --allow-shadow is specified. On Windows, build by hand.`;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const summary = s => s.replace(/^Shorthand:\s*[^.]+\.\s*/i, '').split(/(?<=[.!?])\s/)[0].replace(/\s+/g, ' ').trim();
function frontmatter(value) { const m = value.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/); if (!m) return [{}, value]; const data = {}; for (const line of m[1].split('\n')) { const kv = line.match(/^\s*([\w.-]+):\s*(.*)$/); if (kv) data[kv[1]] = kv[2].replace(/^['"]|['"]$/g, ''); } return [data, m[2]]; }
const skills = readdirSync(resolve(source, 'skills'), { withFileTypes: true }).filter(x => x.isDirectory() && existsSync(resolve(source, 'skills', x.name, 'SKILL.md'))).map(dir => {
  const path = `skills/${dir.name}/SKILL.md`, [meta] = frontmatter(text(path)); const description = meta.description || '';
  const alias = description.match(/^Shorthand:\s*([\w-]+)/i)?.[1] || '—';
  const role = meta['garage-role'];
  if (!role) throw new Error(`Missing metadata.garage-role in ${path}`);
  return { type: 'skills', name: meta.name || dir.name, path, alias, role, description, summary: summary(description), files: readdirSync(resolve(source, 'skills', dir.name), { recursive: true }).filter(x => typeof x === 'string'), url: `/library/skills/${dir.name}/`, sourceUrl: `${repo}/blob/${sha}/${path}` };
});
const manuals = existsSync(resolve(source, 'manuals')) ? readdirSync(resolve(source, 'manuals')).filter(name => name.endsWith('.md') && name !== 'README.md').map(file => {
  const path = `manuals/${file}`, [meta] = frontmatter(text(path)); const name = meta.name || basename(file, '.md');
  return { type: 'manuals', name, alias: `manual v${meta.version || '0.1'}`, role: meta.status || 'provisional', summary: meta.description || `${name} engineering manual.`, description: meta.description || `${name} engineering manual.`, path, url: `/library/manuals/${name}/`, sourceUrl: `${repo}/blob/${sha}/${path}`, manual: true };
}) : [];
const cli = { type: 'cli', name: 'garage', alias: 'CLI', role: 'foundation', summary: 'A CLI for project configuration, private local workflow history, skill and manual installation, GitHub workflow status, a local project dashboard, and on-demand release checks.', description: 'The CLI initializes, upgrades, validates, shows, and changes project configuration; records and reads private local workflow events; installs and verifies canonical skills and adopted manuals; reads issue and pull-request workflow status through gh; serves a local project dashboard with an explicit configuration editor; and checks for newer releases only when asked. It does not install updates, execute workflows, configure agents, connect AI providers, load plugins, or provide remote services.', path: 'cmd/garage/main.go', url: '/library/cli/garage/', sourceUrl: `${repo}/blob/${sha}/cmd/garage/main.go` };
const artifacts = [cli, ...skills, ...manuals];
const artifactLabel = a => ({ skills: 'Skill', manuals: 'Manual', cli: 'CLI' })[a.type];
const roles = [...new Set(skills.map(a => a.role))];
const guideFiles = [
  ['build-from-source', 'Install and build from source', 'README.md'],
  ['configuration', 'Project configuration', 'docs/configuration.md'],
  ['skill-installation', 'Install and verify skills', 'docs/skill-installation.md'],
  ['manuals', 'Adopt technology manuals', 'manuals/README.md'],
  ['stacked-pull-requests', 'Configure stacked pull requests', 'docs/stacked-pull-requests.md'],
  ['operating-environments', 'Supported operating environments', 'docs/operating-environments.md'],
  ['evidence-grounding', 'Ground implementation in evidence', 'docs/evidence-grounding.md'],
  ['principles', 'Engineering principles', 'docs/principles.md'],
  ['project-specs', 'Write project specifications', 'docs/project-specs.md'],
  ['review-evidence', 'Revision-identifiable review evidence', 'docs/review-evidence.md'],
  ['gate-map', 'From issue to merge', 'inspection/gate-map.md'],
  ['filling-roles', 'Filling Crew roles', 'crew/filling-roles.md'],
  ['history', 'Project history', 'docs/history.md'],
  ['first-contribution', 'Your first contribution', 'docs/first-contribution.md']
];
for (const [, , path] of guideFiles) if (!existsSync(resolve(source, path))) throw new Error(`Missing source guide: ${path}`);
function copy(from, to) { mkdirSync(dirname(to), { recursive: true }); cpSync(from, to, { recursive: true }); }
copy(resolve(root, 'assets'), resolve(out, 'assets'));
copy(resolve(root, 'site.css'), resolve(out, 'site.css'));
copy(resolve(root, 'site.js'), resolve(out, 'site.js'));
for (const skill of skills) { const target = resolve(out, 'downloads', `${skill.name}.zip`); mkdirSync(dirname(target), { recursive: true }); execFileSync('zip', ['-qr', target, skill.name], { cwd: resolve(source, 'skills') }); }
for (const manual of manuals) copy(resolve(source, manual.path), resolve(out, 'downloads', `${manual.name}.md`));
/* Navigation. Labels name the page; phrases are the signs over each section and the lines in the phone directory. */
const places = [
  { label: 'How It Works', url: 'how-it-works/', phrase: 'Tour the workshop' },
  { label: 'Get Started', url: 'get-started/', phrase: 'Set up your garage' },
  { label: 'Library', url: 'library/', phrase: 'Find your parts', inside: `${skills.length} skills, ${manuals.length} manuals` },
  { label: 'Learn', url: 'learn/', phrase: 'Learn the craft', inside: `${guideFiles.length} guides` },
  { label: 'Shop Log', url: 'updates/', phrase: 'See what changed', inside: `Latest: ${releaseVersion}` }
];
const findIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>';
function nav(current, depth = '') {
  const home = { label: 'Home', url: '', phrase: 'Welcome to the Garage' };
  const active = place => place === home ? depth === '' : place.url === current;
  // "page" marks the page itself, "true" the section a deeper page belongs to.
  const here = place => active(place) ? ` aria-current="${depth.split('../').length > 2 ? 'true' : 'page'}"` : '';
  const to = place => place === home ? '/' : `${depth}${place.url}`;
  const section = places.find(active);
  const github = `<a class="github" href="${repo}" target="_blank" rel="noopener noreferrer" aria-label="GitHub (opens in a new tab)">GitHub ↗</a>`;
  const bar = places.map((place, index) => `<li${active(place) ? ' class="here"' : ''}><a${here(place)} href="${to(place)}" aria-describedby="sign-${index + 1}">${place.label}</a><span class="sign" id="sign-${index + 1}">${place.phrase}</span></li>`).join('');
  const directory = [home, ...places].map(place => `<li><a${here(place)} href="${to(place)}"><b>${place.label}</b><span>${place.phrase}</span>${active(place) ? '<i>You’re here</i>' : place.inside ? `<i>${place.inside}</i>` : ''}</a></li>`).join('');
  return `<a class="skip" href="#main">Skip to content</a><header class="site-head" data-root="${depth || '/'}"><a class="brand" href="/"><img src="${depth}assets/logo.png" alt="Builder Garage"></a>
<nav class="nav-bar" aria-label="Primary"><ul>${bar}</ul></nav>${section ? `<p class="nav-here">${section.label}</p>` : ''}
<button type="button" class="find" aria-keyshortcuts="Meta+K Control+K" hidden>${findIcon}Find</button>${github}
<details class="nav-sheet"><summary><span class="when-closed">Menu</span><span class="when-open">Close</span></summary><div><button type="button" class="find" hidden>${findIcon}Find a skill, manual, or page</button><nav aria-label="Primary"><ul>${directory}</ul></nav>${github}</div></details>
<dialog class="finder" aria-label="Find a skill, manual, or page"><form method="dialog"><label>${findIcon}<input type="text" role="combobox" aria-expanded="true" aria-controls="found" aria-autocomplete="list" aria-label="Find a skill, manual, or page" placeholder="Try “review” or “Python”" autocomplete="off" autocapitalize="off" spellcheck="false"></label><button>Close</button></form><ul id="found" role="listbox" aria-label="Results"></ul><p role="status"></p></dialog></header>`;
}
function footer(depth='') { return `<footer><img src="${depth}assets/logo.png" alt="Builder Garage"><p><a href="${repo}/blob/${sha}/LICENSE">MIT License</a> · © 2026 B Donald Harris<br><a href="${depth}updates/#source">Source details</a></p><nav aria-label="Footer"><a href="${repo}">GitHub</a><a href="${depth}contribute/">Contribute</a><a href="${depth}privacy/">Privacy</a><a href="${repo}/blob/${sha}/CODE_OF_CONDUCT.md">Code of Conduct</a><a href="${repo}/blob/${sha}/SECURITY.md">Security</a><a href="${depth}rss.xml">RSS</a></nav></footer>`; }
function layout({ title, description, current='', depth='', body }) { return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="${esc(description)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:image" content="${depth}assets/workshop.png"><title>${esc(title)} · Builder Garage</title><link rel="icon" type="image/png" href="${depth}assets/favicon.png"><link rel="apple-touch-icon" href="${depth}assets/favicon.png"><link rel="preload" href="${depth}assets/fonts/archivo-latin-700-normal.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="${depth}assets/fonts/inter-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="${depth}assets/fonts/fonts.css"><link rel="stylesheet" href="${depth}site.css"></head><body>${nav(current,depth)}<main id="main">${body}</main>${footer(depth)}<script src="${depth}site.js"></script></body></html>`; }
const code = (value, title='') => `<div class="code">${title?`<b>${esc(title)}</b>`:''}<button class="copy" aria-label="Copy commands">Copy</button><pre>${esc(value)}</pre><span class="copy-live" aria-live="polite"></span></div>`;
const npmCommand = 'npm install -g @buildergarage/garage';
const pathGuidance = `<p>Use one installation method at a time. If <code>garage version</code> shows an unexpected version, <code>which garage</code> identifies the active executable and <code>type -a garage</code> lists matching executables on macOS and Linux. See <a href="${releaseVerification}#unexpected-version-after-installation">PATH troubleshooting</a>.</p>`;
const npmInstall = `<p>On macOS or Linux with Node.js 20 or later, install the <a href="https://www.npmjs.com/package/@buildergarage/garage">official npm package</a>:</p>${code(npmCommand)}<p>Check the installed version with <code>"$(npm config get prefix)/bin/garage" version</code>. Use the full scoped name; the unscoped npm package <code>garage</code> is unrelated.</p>${pathGuidance}`;
const brewCommand = 'brew tap bdonaldharris/tap\nbrew trust --tap bdonaldharris/tap\nbrew install --cask bdonaldharris/tap/garage\n"$(brew --prefix)/bin/garage" version';
const brewInstall = `<h3>Install with Homebrew</h3><p>On macOS and Linux, use the Builder Garage tap. Use the full cask name: the unrelated Homebrew core formula named <code>garage</code> installs a different product.</p>${code(brewCommand)}<p>Review the <a href="${releaseVerification}#homebrew-macos-and-linux">Homebrew instructions</a>.</p>${pathGuidance}`;
const pageHead = (title,lead,aside='') => `<section class="page-head"><div><h1>${title}</h1><p>${lead}</p></div>${aside}</section>`;
function write(path, html) { const file = resolve(out, path, 'index.html'); mkdirSync(dirname(file), {recursive:true}); writeFileSync(file, openExternalLinks(html)); }
const resourceIcons = {
  cli: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3m6 0h4"/>',
  skills: '<path d="M14.7 6.3a4.5 4.5 0 0 0-5.8 5.8l-5 5a2.1 2.1 0 0 0 3 3l5-5a4.5 4.5 0 0 0 5.8-5.8l-2.6 2.6-2.7-.7-.7-2.7z"/>',
  manuals: '<path d="M12 6c-2-2-5-2-9-1v14c4-1 7-1 9 1m0-14c2-2 5-2 9-1v14c-4-1-7-1-9 1m0-14v14"/>'
};
const resourceCard = (type, name, about, stock) => `<li><a class="resource" href="library/?type=${type}"><span class="resource-label"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${resourceIcons[type]}</svg><span class="resource-name">${name}</span></span><span class="resource-about">${about}</span><span class="resource-stock">${stock}</span></a></li>`;
const workflow = `<ol class="workflow"><li><b>01</b><h3>Discover</h3><p>Understand the system before changing it.</p></li><li><b>02</b><h3>Assess readiness</h3><p>Resolve material uncertainty deliberately.</p></li><li><b>03</b><h3>Implement</h3><p>Keep work scoped to the evidence.</p></li><li class="inspection"><b>04</b><h3>Inspect</h3><p>Independent review tests the real artifact.</p></li><li><b>05</b><h3>Ship</h3><p>Human authority remains with the maintainer.</p></li></ol>`;
write('', layout({
  title: 'Build with AI agents. Keep the engineering.',
  description: 'Builder Garage is a project-embedded engineering framework for responsible construction with AI agents.',
  body: `
    <section class="hero" aria-labelledby="hero-title">
      <div class="container hero-brand">
        <img class="hero-logo" src="assets/logo.png" alt="Builder Garage" width="2172" height="724" fetchpriority="high">
      </div>
      <div class="container hero-grid">
        <div class="hero-copy">
          <h1 id="hero-title">Build with AI agents.<br><span>Keep the engineering.</span></h1>
          <p class="hero-lead">Builder Garage is an engineering framework for builders and teams working with AI agents. It brings reusable practices, technology guidance, and evidence-based workflows into your project, with you in control.</p>
          <p class="actions">
            <a class="button" href="get-started/">Get started</a>
            <a class="button secondary" href="library/">Browse the Library</a>
          </p>
        </div>
        <div class="hero-video">
          <video controls preload="none" width="1920" height="1080" poster="assets/builder-garage-poster.webp" aria-label="Meet Builder Garage, a 72-second introduction">
            <source src="assets/builder-garage-full.mp4" type="video/mp4">
            Your browser does not support video playback. <a href="assets/builder-garage-full.mp4">Download the video.</a>
          </video>
          <button class="video-play" type="button" aria-label="Watch the introduction, 1 minute 12 seconds" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg><span>Watch</span><span class="video-time">1:12</span></button>
        </div>
      </div>
    </section>
    <section class="workflow-section section" aria-labelledby="workflow-title">
      <div class="container">
        <h2 id="workflow-title">Engineering stays in the loop.</h2>
        ${workflow}
        <p>See how these responsibilities came together to change a real project.</p>
        <a href="garage-in-action/">Explore Garage in Action →</a>
      </div>
    </section>
    <section class="dark section shop-section">
      <div class="container">
        <h2>Responsibilities, not products.</h2>
        <div class="shop">
          <article><h3>Workbench</h3><p>Reusable skills and procedures.</p><small>Available · ${skills.length} skills</small></article>
          <article><h3>Crew</h3><p>Explicit agent responsibilities and handoffs.</p><small>Documented</small></article>
          <article><h3>Inspection</h3><p>Independent review and quality gates.</p><small>Documented</small></article>
          <article><h3>Shipping</h3><p>Integration and promotion readiness.</p><small>Documented</small></article>
          <article><h3>Manuals</h3><p>Technology-specific engineering guidance.</p><small>Available · ${manuals.length} manuals</small></article>
        </div>
      </div>
    </section>
    <section class="paths home-paths">
      <div class="container">
        <h2>Start where you need to.</h2>
        <div class="path-grid">
          <article><h3>Bring the whole toolkit.</h3><p>Download the CLI or build it from source, initialize a project, and adopt the practices deliberately.</p><a href="get-started/#framework">Use the framework →</a></article>
          <article><h3>Pick the part you need.</h3><p>Browse reusable engineering skills directly. Each download preserves the source structure.</p><a href="get-started/#artifacts">Use individual artifacts →</a></article>
        </div>
      </div>
    </section>
    <section class="home-bin">
      <div class="container">
        <h2>Open the parts bin.</h2>
        <ul class="resources">${[
          ['cli', 'CLI', 'Sets up your project and installs skills and manuals.', `garage ${releaseVersion}`],
          ['skills', 'Skills', 'How each job gets done, from discovery to shipping.', `${skills.length} skills`],
          ['manuals', 'Manuals', 'Guidance for the languages and frameworks you build with.', `${manuals.length} manuals`]
        ].map(part => resourceCard(...part)).join('')}</ul>
        <a href="library/">Browse the Library →</a>
      </div>
    </section>
    <section class="dark section">
      <div class="container split">
        <div><h2>Guides from the workshop.</h2><p>Source-backed guides cover installation, project configuration, skills, manuals, review evidence, and your first contribution.</p><a href="learn/">Explore Learn →</a></div>
        <div class="log"><h3>Shop Log</h3><a href="updates/">What changed in each release →</a><a href="${repo}/tree/${sha}/docs">Engineering decisions and history</a><a href="contribute/">Help shape the framework →</a></div>
      </div>
    </section>`
}));

write('garage-in-action', layout({
  title: 'Garage in Action', description: 'Follow a real Builder Garage change from discovery through release.', depth: '../',
  body: `<article class="article">
    <h1>Garage in Action</h1>
    <div class="reading">
      <p>How can a project make its settings easier to understand and change without losing the safeguards around them? Builder Garage faced that question when its local dashboard could show a project’s configuration but could not edit it.</p>
      <p>The resulting configuration editor is a real example of engineering with AI agents: people and agents investigated the problem, clarified decisions, implemented and independently reviewed changes, and prepared a release. The <code>garage</code> CLI supported the project; it did not orchestrate these activities.</p>

      <h2>First, understand the problem</h2>
      <p>Discovery examined whether the dashboard could reuse the CLI’s configuration rules and how a person could preview and confirm a safe change. Its initial report suggested limiting the editable settings. Readiness later identified mistakes in that report: the existing concurrency guard did not protect the full web preview-to-save interval, and allowing writes would change the documented read-only contract. The discovery record was corrected rather than silently treated as a decision.</p>
      <p><a href="${repo}/issues/253#issuecomment-7320624457">Read the discovery</a> · <a href="${repo}/issues/253#issuecomment-7320809102">Read the correction</a></p>

      <h2>Stop for decisions and readiness</h2>
      <p>The first readiness assessment said <strong>NOT READY</strong>: the write boundary and which settings could be edited needed a human decision, and the proposed design needed a way to detect changes after preview. The Workflow Owner decided the web view could edit every setting the CLI can change, using the same rules, while writing only the local configuration file. After the decision and a preview-token requirement were recorded, readiness reassessed the work as <strong>READY</strong>.</p>
      <p><a href="${repo}/issues/257#issuecomment-7320770097">Initial readiness</a> · <a href="${repo}/issues/257#issuecomment-7321065410">Human decision</a> · <a href="${repo}/issues/257#issuecomment-7321127920">Reassessment</a></p>

      <h2>Implement, review, and document</h2>
      <p>The implementation reused the CLI’s configuration change pipeline. It added a dashboard settings dialog with a preview and confirmation, and refused to save if the file had changed since preview. The implementation record and pull request described validation and documentation changes; a separately invoked reviewer recorded an approval against the change. Review approval was not, by itself, permission to merge.</p>
      <p><a href="${repo}/issues/257#issuecomment-7321461262">Implementation record</a> · <a href="${repo}/issues/257#issuecomment-7321642415">Independent review</a> · <a href="${repo}/pull/258">First pull request</a></p>

      <h2>Human intent changes the direction</h2>
      <p>The first implementation worked, but the Workflow Owner said its dialog did not match the intended experience. The owner approved a dedicated Configuration view instead. A new readiness assessment and implementation sequence followed, with a consolidated preview for edits across categories. The revised change received an independent review, and the owner separately recorded that the user-facing inspection passed. This was a change in product direction, not the review-correction cycle described below.</p>
      <p><a href="${repo}/issues/257#issuecomment-7322205333">UI direction decision</a> · <a href="${repo}/issues/257#issuecomment-7322426459">Revised readiness</a> · <a href="${repo}/issues/257#issuecomment-7323563884">Independent review</a> · <a href="${repo}/issues/257#issuecomment-7324600265">Human inspection</a> · <a href="${repo}/pull/259">Revised pull request</a></p>

      <h2>Integrate and ship</h2>
      <p>Both configuration-editor pull requests were included in the v0.6.0 release record. Release readiness, human promotion acceptance, and separately authorized promotion were recorded before publication. The release made the change available; it did not deploy it to every project. The pull request also noted that an already running dashboard must be restarted from the new build.</p>
      <p><a href="${repo}/issues/216">Release record</a> · <a href="${repo}/issues/216#issuecomment-7349189664">Promotion acceptance</a> · <a href="${repo}/issues/216#issuecomment-7349350518">Promotion record</a> · <a href="${repo}/releases/tag/v0.6.0">v0.6.0 release</a></p>

      <h2>A separate example: review leads to correction</h2>
      <p>In a different dashboard change, an independent reviewer found that an activity-row alignment fix caused overlapping text at a narrow desktop width. The implementer recorded a correction and its validation; the reviewer re-examined it and recorded approval. That change was integrated separately. The records describe what was observed and reviewed, not a guarantee that every defect was found.</p>
      <p><a href="${repo}/issues/255#issuecomment-7319293891">Changes requested</a> · <a href="${repo}/issues/255#issuecomment-7319381395">Correction</a> · <a href="${repo}/issues/255#issuecomment-7319598769">Re-review</a> · <a href="${repo}/pull/256">Pull request</a></p>

      <h2>How the pieces fit your project</h2>
      <p>For an illustrative setup—not a claim about the history above—a builder can initialize project choices with <code>garage init</code>, choose human authorities and policies, and explicitly adopt technology manuals. The CLI can install the canonical skills and adopted manuals for declared targets. Skills describe bounded procedures for activities such as discovery, planning, implementation, and review; manuals provide guidance rather than workflow requirements.</p>
      <p>A person directs the work and makes the decisions reserved for human authorities. Agents use the applicable procedures and record required evidence on GitHub issues or pull requests. The CLI can also show workflow status and private local history; local history is an annotation, not the authoritative record. <a href="../get-started/">See project setup</a> and <a href="../learn/manuals/">how manuals are adopted</a>.</p>
      <p>Other activities can help before or after a change: the project-spec skill can draft a specification, and the knowledge skill can explain an implementation grounded in evidence. These are optional capabilities, not events asserted to have occurred in the example. Not every change needs a separate discovery or readiness pass. <a href="../library/">Explore the skills and manuals</a>.</p>
      <p>Builder Garage’s full governed workflow is built around GitHub issues and pull requests. Configuration, skill installation, and some conversational activities can also work in other environments, with limits. <a href="../learn/operating-environments/">See operating-environment support</a>.</p>
      <p><a href="../how-it-works/">Learn how Builder Garage works →</a></p>
    </div>
  </article>`
}));

// Editorial labels. Anything without an entry falls back to its source name.
const jobs = {
  'project-spec-workflow': 'Write the spec', 'issue-authoring-workflow': 'Frame the issue', 'prompt-authoring-workflow': 'Shape the prompt',
  'engineering-discovery-workflow': 'Investigate a system', 'implementation-readiness-workflow': 'Check readiness', 'application-implementation-workflow': 'Implement the change',
  'independent-implementation-review': 'Review independently', 'integration-pr-review': 'Integrate the pull request', 'implementation-knowledge-workflow': 'Explain what was built'
};
// Everyday words people search for that the source descriptions do not use.
const searchWords = {
  'project-spec-workflow': 'requirements plan prd new project greenfield design document', 'issue-authoring-workflow': 'ticket task story backlog bug report write',
  'prompt-authoring-workflow': 'ask agent instructions ai template write', 'engineering-discovery-workflow': 'understand explore research legacy codebase analyze code audit',
  'implementation-readiness-workflow': 'plan prepare ready before coding risks questions', 'application-implementation-workflow': 'build code develop feature fix bug',
  'independent-implementation-review': 'code review check test verify quality', 'integration-pr-review': 'merge pr ship release', 'implementation-knowledge-workflow': 'understand document documentation onboarding explain code learn codebase'
};
const taskGroups = [
  ['understand', 'Understand what exists', ['discovery', 'knowledge']], ['plan', 'Plan the work', ['planner', 'readiness']],
  ['build', 'Build and integrate', ['implementer']], ['inspect', 'Inspect the result', ['reviewer']]
];
const groupedRoles = taskGroups.flatMap(([, , names]) => names);
const manualLabels = { aspnetcore: 'ASP.NET Core', dotnet: 'C# / .NET', fastapi: 'FastAPI', go: 'Go', javascript: 'JavaScript', nextjs: 'Next.js', python: 'Python', react: 'React', typescript: 'TypeScript' };
// A manual's cover is a piece of its own syntax, not a vendor logo.
const manualMarks = { aspnetcore: 'app.Map()', dotnet: 'async Task', fastapi: '@app.get', go: ':=', javascript: '() =>', nextjs: '[slug]', python: 'def', react: '</>', typescript: '<T>' };
const manualLabel = m => manualLabels[m.name] || m.name;
const manualMark = m => manualMarks[m.name] || m.name.slice(0, 2);
const skillJob = skill => jobs[skill.name] || skill.name;
// A skill that cites no extension point never reads .garage/config.yaml.
const readsConfig = skill => /\(E\d+/.test(text(skill.path));
const standalone = skills.filter(skill => !readsConfig(skill)), configured = skills.filter(readsConfig);
const setupTag = skill => readsConfig(skill) ? '<span class="setup-tag">Needs a configured project</span>' : '<span class="setup-tag setup-own">Works on its own</span>';
// The first invocation example each skill gives in its own source.
const skillPrompt = skill => [...text(skill.path).matchAll(/```text\n([\s\S]*?)```/g)].flatMap(([, block]) => block.split('\n')).find(line => line.includes(skill.alias) || line.includes(skill.name))?.trim();
const svgIcon = paths => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

function libraryPage() {
  const row = (a, inner, search = '') => `<a class="resource-row" data-type="${a.type}" data-role="${esc(a.type === 'skills' ? a.role : '')}" data-setup="${a.type === 'skills' ? (readsConfig(a) ? 'project' : 'own') : ''}" data-search="${esc(`${artifactLabel(a)} ${a.description} ${search}`)}" href="${a.url}">${inner}</a>`;
  const drawer = a => `<li class="drawer">${row(a, `<span class="drawer-label"><strong>${esc(skillJob(a))}</strong><code>${esc(a.alias)}</code></span><span class="drawer-text">${esc(a.summary)}</span>${setupTag(a)}<small>${esc(a.name)}</small>`, searchWords[a.name])}<a class="part-download" href="../downloads/${a.name}.zip" download aria-label="Download ${esc(a.name)} ZIP">Download ZIP</a></li>`;
  const book = a => `<li class="book">${row(a, `<span class="cover book-${a.name}"><code aria-hidden="true">${esc(manualMark(a))}</code><strong>${esc(manualLabel(a))}</strong><span>${esc(a.alias.replace('manual ', ''))} · ${esc(a.role)}</span></span><span class="book-text">${esc(a.summary)}</span>`, a.name)}<a class="part-download" href="../downloads/${a.name}.md" download aria-label="Download the ${esc(manualLabel(a))} manual as Markdown">Download Markdown</a></li>`;
  const groups = [...taskGroups, ['more', 'More skills', roles.filter(role => !groupedRoles.includes(role))]]
    .map(([id, title, names]) => [id, title, skills.filter(skill => names.includes(skill.role))]).filter(([, , items]) => items.length);
  const body = `<section class="bin-head"><div class="container"><h1>The parts bin</h1><p>Find a skill for the job, a manual for your stack, or the CLI that fits them to your project.</p>
        <label class="search"><span class="sr">Search the library</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/></svg><input id="library-search" type="search" placeholder="Try “code review” or “React”"></label></div></section>
      <section class="toolbar"><div class="tabs" role="group" aria-label="Artifact types">
        <button data-type="all" class="active" aria-pressed="true">All <small>${artifacts.length}</small></button>
        ${['cli', 'skills', 'manuals'].map(type => `<button data-type="${type}" aria-pressed="false">${({cli: 'CLI', skills: 'Skills', manuals: 'Manuals'})[type]} <small>${artifacts.filter(a => a.type === type).length}</small></button>`).join('')}
      </div><button class="filter-toggle" aria-expanded="false">Filters</button></section>
      <section class="library">
        <aside class="filters" aria-label="Skill filters">
          <fieldset class="setup-filters"><legend>Setup</legend><label><input type="checkbox" name="setup" value="own"> Works on its own</label><label><input type="checkbox" name="setup" value="project"> Needs a configured project</label></fieldset>
          <fieldset class="role-filters"><legend>Technician role</legend>${roles.map(role => `<label><input type="checkbox" name="role" value="${esc(role)}"> ${esc(role)}</label>`).join('')}</fieldset></aside>
        <div class="bins"><p id="result-count" aria-live="polite">${artifacts.length} parts</p>
          <section class="bin" aria-labelledby="bin-cli"><h2 id="bin-cli">The tool that fits it together</h2>
            ${row(cli, `<span class="cli-text"><strong>garage</strong><span>${esc(cli.summary)}</span><small>macOS, Linux, and Windows</small></span><span class="cli-screen" aria-hidden="true"><span class="terminal-lights"><i></i><i></i><i></i></span><code>$ garage init</code><code>$ garage skills install</code><code>$ garage status 42</code></span>`, 'install command line terminal download setup')}
          </section>
          <section class="bin" aria-labelledby="bin-skills"><h2 id="bin-skills">Skills, by the job</h2><p>Each one is a written procedure your agent follows. They fit Claude Code, Codex, Copilot, Cursor, and Warp.</p>
            <div class="cabinet">${groups.map(([id, title, items]) => `<section class="bin-group" style="--parts:${items.length}" aria-labelledby="group-${id}"><h3 id="group-${id}">${title}</h3><ul class="drawers">${items.map(drawer).join('')}</ul></section>`).join('')}</div></section>
          <section class="bin" aria-labelledby="bin-manuals"><h2 id="bin-manuals">Manuals, by the stack</h2><p>Design and coding guidance for one technology. A manual applies only when your project adopts it.</p><ul class="bookshelf">${manuals.map(book).join('')}</ul></section>
          <div class="empty" hidden><h2>Nothing in the bin matches.</h2><p>Try a broader word, or start again with everything showing.</p><button class="clear button">Clear search and filters</button></div></div>
      </section>`;
  return layout({ title: 'Library', description: 'Engineering skills by task, technology manuals by stack, and the garage CLI, generated from the Builder Garage source.', current: 'library/', depth: '../', body });
}

function artifactDetail(a, depth = '') {
  const isSkill = a.type === 'skills', isManual = a.type === 'manuals';
  const download = isSkill ? `${depth}downloads/${a.name}.zip` : isManual ? `${depth}downloads/${a.name}.md` : null;
  const [, taskName = '', taskRoles = []] = isSkill ? taskGroups.find(([, , names]) => names.includes(a.role)) || [] : [];
  const related = skills.filter(skill => skill !== a && taskRoles.includes(skill.role));
  let instructions;
  if (isSkill) {
    instructions = `<div class="install-tabs">
      <div role="tablist" aria-label="Install options"><button role="tab" aria-selected="true" aria-controls="copy-panel">Copy this skill</button><button role="tab" aria-selected="false" aria-controls="cli-panel">With the garage CLI</button></div>
      <section id="copy-panel" role="tabpanel">
        <p>Download the ZIP above, preserve the <code>${esc(a.name)}/</code> directory, and place it in a skill directory supported by your harness.</p>
        <p class="callout">Hand-placed skills are unmanaged. Canonical skills resolve project choices through <code>garage config validate</code>, so configuration-dependent steps still need a valid project configuration and <code>garage</code> on PATH. Directly requested discovery does not require configuration for its discovery-applicability decision.</p>
      </section>
      <section id="cli-panel" role="tabpanel" hidden>
        <p>From a project with valid configuration and declared skill targets, install and verify the complete embedded canonical skill set, together with the manuals the project adopts:</p>
        ${code('garage config validate\ngarage skills install\ngarage skills verify')}
        <p>The CLI supports user-scope targets for Claude Code, Codex, Copilot CLI, Cursor, and Warp desktop, and the project-scoped Copilot app target at <code>.github/skills</code>. It does not install individual skills. Cursor and Warp desktop use <code>~/.cursor/skills</code> and <code>~/.warp/skills</code> respectively, with no path override. Warp desktop and Copilot app identity are reported as Unverified; the standalone Warp Agent CLI is not a desktop version proxy. Harness path and collision behavior for the original targets was confirmed on macOS; Linux and Windows behavior remains unconfirmed. Existing unmanaged or modified copies at the target require explicit replacement consent and a backup. Identical Garage-managed peer copies can coexist; blocking collisions must be resolved separately and cannot be overridden. See <a href="${depth}learn/skill-installation/">skill installation</a>.</p>
      </section>
    </div>`;
  } else if (isManual) {
    instructions = `<h2>Adopt and deliver this manual</h2>
      <p>From an initialized project, adopt the manual explicitly, then deliver it at the project's declared skill targets:</p>
      ${code(`garage config add manual ${a.name}\ngarage skills install\ngarage skills verify`)}
      <p>The CLI delivers <code>builder-garage-manual-${esc(a.name)}</code> as a skill. Installation alone does not make the guidance apply: the project's configuration must adopt it. Manuals are guidance, not workflow requirements or configuration files. See <a href="${depth}learn/manuals/">how manuals are used</a>.</p>`;
  } else {
    instructions = `<h2>Install with npm</h2>${npmInstall}
      ${brewInstall}
      <h2>Download a prebuilt CLI</h2>${releaseInfo}
      <h2>Or build from source</h2>${code(sourceInstall, 'macOS and Linux')}
      <p>${esc(installRequirements)} Compiled executables do not require Go at run time.</p>
      ${pathGuidance}
      <p>A plain <code>go build ./cmd/garage</code> reports <code>dev</code>; the source installer derives its version from Git.</p>
      <p><a href="${depth}learn/build-from-source/#build-by-hand">Build by hand, including on Windows →</a></p>`;
  }
  return `<article class="artifact">
    <div class="artifact-title"><div><span class="tag">${artifactLabel(a).toUpperCase()}</span><h1 tabindex="-1">${esc(a.name)}</h1><p>${isSkill && jobs[a.name] ? `${esc(skillJob(a))} · ` : ''}${esc(a.alias)}</p></div>${isManual ? `<div class="cover book-${a.name}" aria-hidden="true"><code>${esc(manualMark(a))}</code><strong>${esc(manualLabel(a))}</strong></div>` : ''}</div>
    <div class="artifact-body"><p class="lead">${esc(a.description)}</p>
      <dl>${isSkill ? `<dt>Technician role</dt><dd>${esc(a.role)}</dd><dt>Setup</dt><dd>${setupTag(a)}</dd>${skillPrompt(a) ? `<dt>Example prompt</dt><dd><code>${esc(skillPrompt(a))}</code></dd>` : ''}` : isManual ? `<dt>Status</dt><dd>${esc(a.role)}</dd>` : `<dt>Requirement</dt><dd>Go ${esc(goVersion)} to build from source</dd>`}</dl>
      <p class="actions">${download ? `<a class="button" href="${download}" download>Download ${isManual ? 'Markdown' : '.zip'}</a>` : ''}<a class="button secondary ink" href="${a.sourceUrl}">View on GitHub ↗</a></p>
      <details class="technical-details"><summary>Technical details</summary>
        <dl><dt>Source revision</dt><dd><a href="${repo}/commit/${sha}">${esc(version)} · ${shortSha}</a></dd>${isSkill ? `<dt>Files</dt><dd>${a.files.map(esc).join(', ')}</dd>` : ''}
        </dl>
      </details>${instructions}${related.length ? `<nav class="related" aria-label="Related skills"><h2>More skills to ${esc(taskName.toLowerCase())}</h2><ul>${related.map(s => `<li><a href="${depth}library/skills/${s.name}/">${esc(skillJob(s))}</a></li>`).join('')}</ul></nav>` : ''}
    </div>
  </article>`;
}
write('library', libraryPage());
for (const a of artifacts) {
  const depth = '../../../';
  write(`library/${a.type}/${a.name}`, layout({
    title: a.name, description: 'Builder Garage artifacts generated from the pinned framework source.', current: 'library/', depth,
    body: `<section class="detail-page"><a class="back" href="${depth}library/">← Back to Library</a>${artifactDetail(a, depth)}</section>`
  }));
}

const releaseAsset = name => release.assets.find(asset => asset.name === name);
const releaseNumber = releaseVersion.slice(1);
function downloadLink(name, label) {
  const asset = releaseAsset(name);
  return asset ? `<a class="button secondary ink" href="${esc(asset.url)}">${esc(label)}</a>` : '';
}
write('download', layout({
  title: 'Download the CLI', description: 'Download the Builder Garage CLI for your operating system.', depth: '../',
  body: `${pageHead('Download the CLI.', `Choose an operating system and architecture for garage ${esc(releaseVersion)}.`)}
    <section class="content download-page">
      <p>Prebuilt executables run without Go. Downloads come from the <a href="${releaseUrl}">${esc(releaseVersion)} GitHub release</a>.</p>
      <fieldset class="os-selector" hidden>
        <legend>Operating system</legend>
        <div class="os-options">
          <label><input type="radio" name="download-os" value="windows"><span>Windows</span></label>
          <label><input type="radio" name="download-os" value="macos"><span>macOS</span></label>
          <label><input type="radio" name="download-os" value="linux"><span>Linux</span></label>
          <label><input type="radio" name="download-os" value="all" checked><span>All systems</span></label>
        </div>
      </fieldset>
      <p>Choose your processor architecture; if unsure, check your system settings. Select a different operating system if downloading for another computer.</p>
      <section class="download-platform" data-platform="windows"><h2>Windows</h2>
        <div class="download-links">${downloadLink(`garage_${releaseNumber}_windows_amd64.zip`, 'Windows · x64 (.zip)')}${downloadLink(`garage_${releaseNumber}_windows_arm64.zip`, 'Windows · ARM64 (.zip)')}</div>
      </section>
      <section class="download-platform" data-platform="macos"><h2>macOS</h2>
        <div class="download-links">${downloadLink(`garage_${releaseNumber}_darwin_arm64.pkg`, 'macOS · Apple silicon (.pkg)')}${downloadLink(`garage_${releaseNumber}_darwin_amd64.pkg`, 'macOS · Intel (.pkg)')}${downloadLink(`garage_${releaseNumber}_darwin_arm64.tar.gz`, 'macOS · Apple silicon (.tar.gz)')}${downloadLink(`garage_${releaseNumber}_darwin_amd64.tar.gz`, 'macOS · Intel (.tar.gz)')}</div>
        <p>${macTrust}</p>
        ${hasMacPackages ? '<p>The signed installer places <code>garage</code> in <code>/usr/local/bin</code> and its versioned files in <code>/usr/local/lib/buildergarage</code>. Use the installer’s uninstall helper before switching to another installation method.</p>' : ''}
        ${npmInstall}
        ${brewInstall}
      </section>
      <section class="download-platform" data-platform="linux"><h2>Linux</h2>
        <div class="download-links">${downloadLink(`garage_${releaseNumber}_linux_amd64.tar.gz`, 'Linux · x64 (.tar.gz)')}${downloadLink(`garage_${releaseNumber}_linux_arm64.tar.gz`, 'Linux · ARM64 (.tar.gz)')}${downloadLink(`garage_${releaseNumber}_linux_amd64.deb`, 'Linux · x64 (.deb)')}${downloadLink(`garage_${releaseNumber}_linux_arm64.deb`, 'Linux · ARM64 (.deb)')}${downloadLink(`garage-${releaseNumber}-1.x86_64.rpm`, 'Linux · x64 (.rpm)')}${downloadLink(`garage-${releaseNumber}-1.aarch64.rpm`, 'Linux · ARM64 (.rpm)')}</div>
        ${npmInstall}
        ${brewInstall}
      </section>
      <h2>Check for updates</h2>
      <p>Run <code>garage update check</code> to compare your installed version with the latest published release. It only checks when you run it and never installs an update.</p>
      <h2>Verify before running</h2>
      <p>Verify the signed checksum manifest and your archive or package checksum before running or installing. Artifact attestations are also available. Verification establishes integrity and origin, not operating-system publisher trust. Follow the <a href="${releaseVerification}">release verification instructions</a>.</p>
      <p><a href="${esc(releaseAsset(`garage_${releaseNumber}_checksums.txt`).url)}">Checksum manifest ↗</a> · <a href="${esc(releaseAsset(`garage_${releaseNumber}_checksums.txt.sigstore.json`).url)}">Signature bundle ↗</a></p>
      <p>The CLI release is ${esc(releaseVersion)} (<a href="${repo}/commit/${release.revision}">${release.revision.slice(0, 7)}</a>); the site's Library and guides use the separately pinned ${esc(version)} source snapshot (<a href="${repo}/commit/${sha}">${shortSha}</a>). ${release.revision === sha ? 'The Library skills and manuals match the source embedded in this release.' : 'The release and the site snapshot are from different revisions.'}</p>
      <p><a href="../get-started/#framework">Continue to project setup and source builds →</a></p>
    </section>`
}));
const harness = `<table><thead><tr><th>Harness</th><th>CLI-managed directory</th></tr></thead><tbody>
  <tr><th>Claude Code</th><td><code>~/.claude/skills</code></td></tr>
  <tr><th>Codex</th><td><code>~/.codex/skills</code></td></tr>
  <tr><th>Copilot CLI</th><td><code>~/.copilot/skills</code></td></tr>
  <tr><th>Copilot app</th><td><code>.github/skills</code> (project)</td></tr>
  <tr><th>Cursor</th><td><code>~/.cursor/skills</code></td></tr>
  <tr><th>Warp desktop</th><td><code>~/.warp/skills</code></td></tr>
</tbody></table>`;
/* Getting Started: two bays, one path at a time */
const tools = [
  ['claude-code', 'Claude Code', '~/.claude/skills'], ['codex', 'Codex', '~/.codex/skills'], ['copilot-cli', 'Copilot CLI', '~/.copilot/skills'],
  ['copilot-app', 'Copilot app', '.github/skills'], ['cursor', 'Cursor', '~/.cursor/skills'], ['warp-desktop', 'Warp desktop', '~/.warp/skills']
];
const toolPicker = name => `<fieldset class="tool-picker" hidden><legend>Which agent tool do you use?</legend><div class="os-options">${tools.map(([id, label, path], i) => `<label><input type="radio" name="${name}" value="${id}" data-label="${label}" data-path="${path}"${i ? '' : ' checked'}><span>${label}</span></label>`).join('')}</div></fieldset>`;
const terminal = (title, body) => `<div class="terminal"><div class="terminal-bar"><span class="terminal-lights" aria-hidden="true"><i></i><i></i><i></i></span><span>${title}</span></div>${body}</div>`;
const step = (n, id, title, copy, panel) => `<li class="step" id="${id}"><div class="step-copy"><b class="step-number" aria-hidden="true">${n}</b><h3>${title}</h3>${copy}</div><div class="step-panel">${panel}</div></li>`;
const peg = skill => `<li><a href="../library/skills/${skill.name}/"><strong>${esc(skillJob(skill))}</strong><code>${esc(skill.alias)}</code></a></li>`;
const icon = paths => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
const bayIcons = [resourceIcons.skills, '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-4 2.500-6 6-6s6 2 6 6M16 5.500a3 3 0 0 1 0 5M18 14.500c2 .8 3 2.700 3 5.500"/>', resourceIcons.manuals, '<circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/>', '<path d="M3 8h18v12H3zM5 4h14l2 4H3zM9 12h6"/>'].map(icon);
const bay = (id, title, lead, icons) => `<a class="bay" href="#${id}"><span class="bay-door" aria-hidden="true"></span><span class="bay-sign"><strong>${title}</strong><span>${lead}</span></span><span class="bay-icons" aria-hidden="true">${icons}</span></a>`;
const note = (title, body) => `<details><summary>${title}</summary><div>${body}</div></details>`;
write('get-started', layout({
  title: 'Get started', description: 'Install the garage CLI and set up Builder Garage in a project, or take a single engineering skill or technology manual.', current: 'get-started/', depth: '../',
  body: `<section class="bays-head"><div class="container">
      <h1>Two ways into the Garage.</h1>
      <p>Set up the whole framework in a project, or take only the skill or manual you need.</p>
      <nav class="bays" aria-label="Adoption paths">
        ${bay('framework', 'The whole framework', 'Install one CLI, then set up your project. Four steps.', bayIcons.join(''))}
        ${bay('artifacts', 'Individual parts', `Pick from ${skills.length} skills and ${manuals.length} manuals. No install needed to start.`, bayIcons[0] + bayIcons[2])}
      </nav>
    </div></section>
    <section class="bay-floor" id="framework" aria-labelledby="framework-title"><div class="container">
      <h2 id="framework-title">Set up the framework</h2>
      <ol class="steps">
      ${step(1, 'install', 'Install the CLI', `<p><code>garage</code> ${esc(releaseVersion)} runs on macOS, Linux, and Windows, on x64 and ARM64. Pick one method and stay with it.</p><p>Then run <code>garage version</code> to check it.</p>`,
        terminal('garage / quick start', `<div class="tabs-dark" data-tabs>
          <div role="tablist" aria-label="Installation method" hidden>${[['npm', 'npm'], ['brew', 'Homebrew'], ['download', 'Download'], ['source', 'Source']].map(([id, label], i) => `<button role="tab" id="tab-${id}" aria-controls="panel-${id}" aria-selected="${!i}">${label}</button>`).join('')}</div>
          <div role="tabpanel" id="panel-npm" aria-labelledby="tab-npm">${code(npmCommand, 'macOS and Linux')}<p class="install-note">Requires Node.js 20 or later. Use the full scoped name; the unscoped <code>garage</code> package is unrelated.</p></div>
          <div role="tabpanel" id="panel-brew" aria-labelledby="tab-brew">${code(brewCommand, 'macOS and Linux')}<p class="install-note">Use the full cask name; Homebrew’s own <code>garage</code> formula is a different product. <a href="${releaseVerification}#homebrew-macos-and-linux">Homebrew instructions</a></p></div>
          <div role="tabpanel" id="panel-download" aria-labelledby="tab-download"><div class="download-panel"><p>Windows <code>.zip</code>, macOS <code>.pkg</code>, Linux <code>.deb</code> and <code>.rpm</code>, or a plain archive. No Node.js or Go required.</p><a class="button" href="../download/">Choose a download</a></div><p class="install-note">On Windows, this is the way to install.</p></div>
          <div role="tabpanel" id="panel-source" aria-labelledby="tab-source">${code(sourceInstall, 'macOS and Linux')}<p class="install-note">Requires Go ${esc(goVersion)}. Installs to <code>~/.local/bin</code>. <a href="../learn/build-from-source/#build-by-hand">Windows and manual builds</a></p></div>
        </div>`))}
      ${step(2, 'configure', 'Set up your project', `<p>Run this from your project’s root. <code>garage init</code> walks you through each choice in plain language, shows a summary, and writes one file only after you say yes.</p>`,
        `${terminal('your-project', code('garage init\ngarage config validate'))}
        <h4>Have these answers ready</h4>
        <dl class="answers"><div><dt>Who decides</dt><dd>The people who own the workflow, accept a change, and accept that the result is what you intended. One person can hold all three.</dd></div>
        <div><dt>Your agent tools</dt><dd>Where <code>garage</code> should install skills. Choose at least one.</dd></div>
        <div><dt>Your stack</dt><dd>Which manuals the project adopts, if any.</dd></div>
        <div><dt>Your branch</dt><dd>Where pull requests go. Everything else has a default.</dd></div></dl>
        ${note('See the file it writes', `<pre class="file">schema_version: 2
project:
  integration_branch: main
  discovery:
    mode: implementer-judgment
  authorities:
    workflow_owner:
      role: lead maintainer
    change_acceptor:
      role: maintainer
    product_intent_acceptor:
      role: Workflow Owner
  guidance:
    manuals:
      - name: typescript
        version: "0.1"</pre><p>This is <code>.garage/config.yaml</code>, the only place your project’s choices live. <a href="../learn/configuration/">Configuration guide</a></p>`)}`)}
      ${step(3, 'skills', 'Give your agent the skills', `<p>One command installs all ${skills.length} skills, plus the manuals your project adopted, where your agent looks for them. The second checks every copy.</p>`,
        `${toolPicker('framework-tool')}
        ${terminal('your-project', code('garage skills install\ngarage skills verify'))}
        <p class="tool-result" hidden>Skills for <b data-tool="label">Claude Code</b> go in <code data-tool="path">~/.claude/skills</code>.</p>
        <div class="tool-result" hidden>${note('Didn’t choose <span data-tool="label">Claude Code</span> during setup?', `<p>Add it, then install again.</p>${code('garage config add skill-target claude-code')}`)}</div>
        <p>Installing never starts an agent or a workflow.</p>`)}
      ${step(4, 'first-job', 'Hand over the first job', `<p>Open your agent in the project and ask in plain words. Name the skill so it knows which practice to follow.</p>`,
        `<div class="first-jobs">${[['Get to know a codebase', 'impl-knowledge: give me a scope map of the whole application, overview depth'], ['Start something new', 'draft the project spec using spec-design'], ['Check an issue before building', 'assess #42 using readiness-workflow']].map(([title, prompt]) => `<div><h4>${title}</h4>${code(prompt)}</div>`).join('')}</div><p>Replace <code>#42</code> with an issue in your repository. You direct each step; <code>garage</code> doesn’t run agents for you.</p>`)}
      </ol>
      <h2>If something looks off</h2>
      <div class="notes">
        ${note('<code>garage version</code> shows a version you didn’t expect', pathGuidance + `<p>${esc(installRequirements)}</p>`)}
        ${note('You want to verify a download first', `${releaseInfo}<p>On macOS and Linux, you can also <a href="../learn/build-from-source/#install-a-release">install a verified release with <code>install.sh</code></a>.</p>`)}
        ${note('Validation rejects a person or role', `<p>Use real authority roles and members, not placeholders such as <code>ROLE</code> or <code>TBD</code>. Existing placeholder authorities fail validation and must be corrected in the configuration file before using <code>garage config set</code> or <code>unset</code>. <code>garage config show</code> displays every setting, including companion settings.</p>`)}
        ${note('Installing skills stops on a collision', `<p>Another skill with the same name is in a folder your agent also reads. Identical Garage-managed peer copies can coexist; modified, different-revision, or unmanaged peer copies remain blocking collisions and must be resolved before retrying. <a href="../learn/skill-installation/">Skill installation guide</a></p>`)}
        ${note('Your agent tool is reported as Unverified', `<p>This is a warning, not a failure. The installed version differs from the one Garage last confirmed, or can’t be determined. Path and collision behavior for the original targets was confirmed on macOS; Linux and Windows behavior remains unconfirmed.</p><p>Warp desktop is supported on macOS, Linux, and Windows, but its desktop identity is reported as Unverified because there is no stable cross-platform probe. Copilot app identity is also reported as Unverified.</p>`)}
        ${note('You need the exact skill folders', `${harness}<p>Copilot app is project-scoped; the other targets are user-scoped. The CLI also honors <code>CLAUDE_CONFIG_DIR</code>, <code>CODEX_HOME</code>, and <code>COPILOT_HOME</code>; Cursor and Warp desktop have no path override, nor does Copilot app.</p>`)}
        ${note('You keep suggestions in GitHub Discussions', `<p>For improvement suggestions, a project can use an issue, choose none, or configure GitHub Discussions categories. Discussions must be enabled and the categories created by a person; <code>garage config validate</code> checks their configuration, not whether they exist or Discussions is enabled. This needs garage v0.8.0 or later. <a href="../learn/configuration/#github-discussions-as-the-suggestions-backlog">Configure a suggestions backlog</a></p>`)}
      </div>
    </div></section>
    <section class="bay-floor" id="artifacts" aria-labelledby="artifacts-title"><div class="container">
      <h2 id="artifacts-title">Pick a skill by the job</h2>
      <div class="pegboard">
        <div><h3>Works on its own</h3><p>Never reads project setup. Start here.</p><ul class="pegs pegs-ready">${standalone.map(peg).join('')}</ul></div>
        <div><h3>Needs a configured project</h3><p>At some steps, these read your project’s choices through the <code>garage</code> CLI, and stop if it isn’t set up.</p><ul class="pegs">${configured.map(peg).join('')}</ul></div>
      </div>
      <h2>Or a manual for your stack</h2>
      <p>Each one is a plain Markdown file of design and coding guidance. All are currently ${[...new Set(manuals.map(m => m.role))].map(esc).join(' or ')}.</p>
      <ul class="shelf">${manuals.map(m => `<li><a class="book-${m.name}" href="../library/manuals/${m.name}/"><span>${esc(manualLabel(m))}</span></a></li>`).join('')}</ul>
      <h2>Fit it yourself</h2>
      <ol class="steps">
      ${step(1, 'get-part', 'Download the part', `<p>Every part has a Library page with its download, source, and details.</p>`, `<p class="actions"><a class="button" href="../downloads/implementation-knowledge-workflow.zip">Download the example skill</a><a class="button secondary ink" href="../library/">Browse the Library</a></p><p>The example, <code>impl-knowledge</code>, explains how existing code works. It’s a good first try because it needs no setup.</p>`)}
      ${step(2, 'place-part', 'Put it where your agent looks', `<p>Keep the skill’s folder intact. A manual can live anywhere your agent can read it.</p>`,
        `${toolPicker('part-tool')}${terminal('macOS and Linux', code('mkdir -p ~/.claude/skills\nunzip ~/Downloads/implementation-knowledge-workflow.zip -d ~/.claude/skills'))}<p class="tool-result" data-project-tool hidden>Run this from your project’s root. Copilot app reads skills from the project itself.</p><p>On Windows, extract the ZIP into the same folder under your user profile.</p>`)}
      ${step(3, 'use-part', 'Ask for it by name', `<p>Start your agent in any project and use the skill’s short name.</p>`, terminal('your agent', code('impl-knowledge: give me a scope map of the whole application, overview depth')))}
      </ol>
      <div class="upgrade"><div><h2>Ready for the rest?</h2><p>The CLI keeps skills current and checks each copy. It won’t overwrite the ones you placed by hand unless you say so with <code>--replace</code>, and it backs them up first.</p></div><a class="button" href="#framework">Set up the framework</a></div>
    </div></section>
    <section class="dark section next-section"><div class="container">
      <h2>Once you’re set up</h2>
      <div class="next">
        <a href="../how-it-works/"><strong>Learn the operating model</strong><span>Roles, handoffs, and who approves what.</span></a>
        <a href="../garage-in-action/"><strong>Follow a real change</strong><span>From discovery to release, with the records.</span></a>
        <a href="../learn/configuration/"><strong>Tune your configuration</strong><span>Every setting, and what it changes.</span></a>
      </div>
      <p id="what-exists-today">The CLI sets up, checks, and reports. It doesn’t run workflows, configure agents, or connect to AI providers. <a href="../how-it-works/">See what it does today</a></p>
    </div></section>`
}));
/* How It Works: one change, carried through the shop */
const lamp = '<path class="cone" d="M104 34 26 206h188L136 34z"/><path d="M120 0v14"/><path class="shade" d="M98 32c2-12 10-18 22-18s20 6 22 18z"/>';
const scenes = {
  workbench: '<rect class="panel" x="38" y="58" width="164" height="70" rx="4"/><g class="dots"><path d="M50 70h140M50 84h140M50 98h140M50 112h140" stroke-dasharray="0 14"/></g><path class="tool" d="M66 68v34M60 68h12M66 102v16" stroke-width="5"/><path class="tool gold" d="M98 70h26v12H98zM111 82v36" stroke-width="4"/><path class="tool" d="M150 70a9 9 0 1 0 14 0M157 82v36" stroke-width="5"/><rect class="solid" x="26" y="150" width="188" height="11" rx="2"/><path d="M42 161v45M198 161v45M42 182h156"/><rect class="solid" x="122" y="164" width="66" height="16" rx="2"/><path class="goldline" d="M148 172h14"/><path class="solid" d="M58 150v-12h22v12M52 138h34"/>',
  crew: '<rect class="panel" x="42" y="56" width="156" height="52" rx="4"/><path d="M56 72h36M56 84h50M56 96h28M128 72h54M128 84h38M128 96h46"/><g class="person"><circle cx="120" cy="118" r="17"/><path d="M88 206v-32c0-20 12-32 32-32s32 12 32 32v32z"/></g><g class="bot"><path d="M54 130v-9"/><circle cx="54" cy="118" r="3"/><rect x="36" y="130" width="36" height="28" rx="8"/><path d="M47 143v4M61 143v4"/><path d="M30 206v-22c0-10 6-16 16-16h16c10 0 16 6 16 16v22z"/></g><g class="bot"><path d="M186 130v-9"/><circle cx="186" cy="118" r="3"/><rect x="168" y="130" width="36" height="28" rx="8"/><path d="M179 143v4M193 143v4"/><path d="M162 206v-22c0-10 6-16 16-16h16c10 0 16 6 16 16v22z"/></g>',
  manuals: '<g class="spines"><path class="s1" d="M44 62h22v60H44z"/><path class="s2" d="M69 70h18v52H69z"/><path class="s3" d="M90 58h24v64H90z"/><path class="s4" d="M117 68h18v54h-18z"/><path class="s1" d="M138 62h20v60h-20z"/><path class="s2" d="m164 66 18-5 15 56-18 5z"/><path class="s3" d="M44 142h18v52H44z"/><path class="s1" d="M65 136h24v58H65z"/><path class="s4" d="M92 146h20v48H92z"/><path class="s2" d="M150 138h22v56h-22z"/><path class="s1" d="M175 144h20v50h-20z"/></g><path class="solid" d="M34 122h172v7H34zM34 194h172v7H34z"/><path d="M34 50v156M206 50v156"/>',
  inspection: '<rect class="solid" x="30" y="156" width="180" height="10" rx="2"/><path d="M48 166v40M192 166v40"/><path class="part" d="M84 156v-22h16v-12h40v12h16v22z"/><circle class="hole" cx="120" cy="140" r="7"/><path d="M190 156v-48l-34-22" stroke-width="4"/><circle class="lens" cx="134" cy="104" r="28"/><path class="goldline" d="m122 104 9 9 16-18" stroke-width="5"/><path d="M42 156v-22h26v22M48 142h14M48 148h10"/>',
  shipping: '<path class="solid" d="M34 194h172v8H34z"/><path d="M46 202v6M120 202v6M194 202v6"/><rect class="crate" x="44" y="126" width="72" height="68" rx="2"/><rect class="crate" x="122" y="126" width="72" height="68" rx="2"/><path d="M44 146h72M122 146h72M80 126v20M158 126v20"/><rect class="crate top" x="82" y="62" width="72" height="62" rx="2"/><path class="goldline" d="m104 92 10 10 20-22" stroke-width="5"/>'
};
const areas = [
  ['workbench', 'Workbench', 'Skills: how each job is done.', `Available: ${skills.length} skills`], ['crew', 'Crew', 'Who acts, and who decides.', 'Documented roles'],
  ['manuals', 'Manuals', 'Guidance for your technology.', `Available: ${manuals.length} manuals`], ['inspection', 'Inspection', 'Someone else checks the work.', 'Documented contract'],
  ['shipping', 'Shipping', 'People accept it. Then it ships.', 'Documented gates']
];
const stage = ({ id, n = '', name, where, question, who, does, leaves, stops, extra = '' }) => `<li class="stage" id="stage-${id}" data-stage="${id}" data-areas="${where}" data-stamp="${esc(leaves[0])}" data-by="${esc(who)}">
  <h3 tabindex="-1">${n ? `<span class="stage-number">${n}</span>` : ''}${name}</h3><p class="stage-question">${question}</p><p>${does}</p>${extra}
  <dl><div><dt>Where</dt><dd>${where.split(' ').map(area => areas.find(([id]) => id === area)[1]).join(' and ')}</dd></div><div><dt>Who</dt><dd>${who}</dd></div><div><dt>Leaves</dt><dd>${leaves[1]}</dd></div><div><dt>Stops</dt><dd>${stops}</dd></div></dl></li>`;
const threeQuestions = '<p>Approval takes yes, no, and yes, in that order.</p><ol class="contract"><li>Were the issue’s acceptance criteria met? <b>Yes</b></li><li>Did it introduce a new bug or regression? <b>No</b></li><li>Does it work? <b>Yes</b></li></ol>';
const tour = [['discover', 'Discover'], ['ready', 'Assess readiness'], ['implement', 'Implement'], ['inspect', 'Inspect'], ['ship', 'Ship']];
const technicianWork = {
  discovery: 'What does the system actually do?', readiness: 'Is this understood well enough to build?', planner: 'How should the work be framed?',
  implementer: 'Builds, corrects, and integrates.', reviewer: 'Was it independently shown to be correct?', knowledge: 'What was actually built?'
};
const deeper = (title, body) => `<details><summary>${title}</summary><div>${body}</div></details>`;
write('how-it-works', layout({
  title: 'How Builder Garage works', description: 'Follow one change through the Builder Garage workshop: who acts, what evidence they leave, and who decides.', current: 'how-it-works/', depth: '../',
  body: `<section class="shop-floor" aria-labelledby="shop-title"><div class="container">
      <h1 id="shop-title">Follow one change through the shop.</h1>
      <p class="shop-lead">Builder Garage defines who does each part of the work, what evidence they leave, and where they stop. The CLI supports the work; it does not orchestrate it.</p>
      <ul class="stations">${areas.map(([id, name, what, state]) => `<li class="station" id="${id}" data-area="${id}"><svg viewBox="0 0 240 212" aria-hidden="true">${lamp}<g class="scene">${scenes[id]}</g></svg><h2>${name}</h2><p>${what}</p><small>${state}</small></li>`).join('')}</ul>
      <div class="tour">
        <nav class="tour-nav" aria-label="Stages of the work" hidden>${tour.map(([id, name], i) => `<button type="button" data-go="${id}"><span>${i + 1}</span>${name}</button>`).join('')}</nav>
        <div class="tour-body">
          <ol class="stages">
            ${stage({ id: 'discover', n: 1, name: 'Discover', where: 'workbench crew', question: 'What does the system actually do today?', who: 'The discovery Technician', does: 'Someone investigates the code before anyone proposes changing it. Your project decides when a change needs this.', leaves: ['Discovery report', 'A discovery report on the issue'], stops: 'It changes nothing, and it doesn’t authorize building.' })}
            ${stage({ id: 'ready', n: 2, name: 'Assess readiness', where: 'workbench crew', question: 'Is this understood well enough to build?', who: 'The readiness Technician', does: 'Open questions get answered now, not halfway through the code. Product decisions go to a person. Small, clear changes can skip a separate pass.', leaves: ['Readiness: READY', 'One decision: <code>READY</code> or <code>NOT READY</code>'], stops: 'At that decision. Later checks still apply.' })}
            ${stage({ id: 'implement', n: 3, name: 'Implement', where: 'workbench manuals', question: 'Is it complete, and ready for someone else to check?', who: 'Agent #1, the implementer', does: 'Agent #1 builds what the issue asks for, following the skill and any manuals your project adopted, then validates it.', leaves: ['[AGENT #1 — IMPLEMENTATION]', 'A record on the issue that identifies the exact work'], stops: 'Before opening a pull request. It can’t approve its own work.' })}
            ${stage({ id: 'inspect', n: 4, name: 'Inspect', where: 'inspection', question: 'Three questions, every time.', who: 'Agent #2, the reviewer', does: 'Agent #2 works in a separate context from Agent #1. It may be the same tool or model, but it never shares the builder’s session.', extra: threeQuestions, leaves: ['[AGENT #2 — INDEPENDENT REVIEW]', 'A verdict on the issue: approved, or changes required'], stops: 'At the verdict. It never fixes what it finds.' })}
            ${stage({ id: 'correct', name: 'If changes are required, correct', where: 'workbench manuals', question: 'Back to the bench, then back to inspection.', who: 'Agent #1, in a new run', does: 'Agent #1 fixes the findings. That doesn’t restore approval: Agent #2 has to review the complete work again.', leaves: ['[AGENT #1 — CORRECTION]', 'A correction record that answers the findings'], stops: 'At the hand-back to Agent #2.' })}
            ${stage({ id: 'pause', name: 'After three rounds, pause', where: 'inspection crew', question: 'Why does this keep coming back?', who: 'Agent #2, and sometimes the Workflow Owner', does: 'If blocking findings remain after three corrections, work pauses. Agent #2 looks for the cause before a fourth attempt. Nothing is waived.', leaves: ['Loop investigation', 'An investigation on the issue'], stops: 'Work resumes only on what the investigation recorded.' })}
            ${stage({ id: 'ship', n: 5, name: 'Ship', where: 'shipping crew', question: 'Do we accept this, and is it what we meant?', who: 'People: the change acceptor and the product-intent acceptor', does: 'Agent #1 opens the pull request. Required checks run, and deployment needs are stated. Then people make two separate decisions.', leaves: ['Pull request, accepted by people', 'The pull request, its checks, and a person’s approval'], stops: 'Agent #2’s approval permits a pull request. It never authorizes a merge.' })}
          </ol>
          <aside class="ticket" aria-label="Work ticket" hidden><p class="ticket-title"><b>Work ticket</b><span>Example change</span></p><ol tabindex="0" aria-label="Records so far"></ol><p class="ticket-note">Every record lives on the GitHub issue or pull request, not in a chat.</p></aside>
        </div>
        <div class="tour-actions" hidden><button type="button" class="button" data-next></button><button type="button" class="button secondary" data-changes hidden>Require changes</button><p>You’re moving the ticket. In a real project, a person starts each step.</p></div>
      </div>
      <p class="shop-after">The flow is an overview, not a mandatory checklist. <a href="../garage-in-action/">See a real change go from discovery to release</a></p>
    </div></section>
    <section class="content how-content">
      <h2 id="roles">People decide. Technicians do the work.</h2>
      <p class="how-lead">The Technician roles are discovery, readiness, planner, implementer, reviewer, and knowledge. A person or an agent can fill any of them. The three decisions above them stay with people.</p>
      <div class="crew-chart">
        <ul class="deciders"><li><strong>Workflow Owner</strong><span>How should we work?</span></li><li><strong>Change acceptor</strong><span>Do we accept this change?</span></li><li><strong>Product-intent acceptor</strong><span>Is this what we meant?</span></li></ul>
        <ul class="technicians">${roles.map(role => `<li><strong>${esc(role)}</strong><span>${esc(technicianWork[role] || '')}</span>${role === 'implementer' ? '<b>Agent #1</b>' : role === 'reviewer' ? '<b>Agent #2</b>' : ''}<a href="../library/?role=${encodeURIComponent(role)}">${skills.filter(s => s.role === role).length === 1 ? 'See the skill' : `See ${skills.filter(s => s.role === role).length} skills`}<span class="sr"> for ${esc(role)}</span></a></li>`).join('')}</ul>
      </div>
      <p>Agent #1 and Agent #2 are workflow positions, not personalities. One context never both builds and reviews the same work. <a href="../learn/filling-roles/">How people and agents fill the roles</a></p>
      <h2 id="how-parts-connect">One short prompt connects the parts.</h2>
      <p class="how-lead">The prompt stays short because everything else already has a place.</p>
      <div class="prompt-map">
        <p class="prompt-line"><span class="p1">Implement</span> <span class="p2">#42</span> using <span class="p3">implement-workflow</span></p>
        <ul><li class="p1"><strong>The prompt says what to do now</strong><span>You decide the next step and who takes it.</span></li><li class="p2"><strong>The issue says what’s wanted</strong><span>It holds the requirements, limits, and records of the work.</span></li><li class="p3"><strong>The skill says how</strong><span>It holds the procedure, the role, and the stopping point.</span></li></ul>
        <ul class="prompt-support"><li><strong>Manuals add technology guidance</strong><span>They inform the work. They aren’t requirements.</span></li><li><strong>Your configuration holds project choices</strong><span>Skills read who decides, and which branch to use.</span></li><li><strong><code>garage</code> puts it all in place</strong><span>It installs and checks the parts. It never runs them.</span></li></ul>
      </div>
      <h2 id="cli">What the CLI does, and what it leaves to you.</h2>
      <div class="cli-split"><div><h3>It can</h3><ul><li>Set up and check project configuration</li><li>Install and verify skills and manuals</li><li>Show where an issue or pull request stands</li><li>Keep a private local history</li><li>Open a local dashboard</li></ul></div><div><h3>It doesn’t</h3><ul><li>Run a workflow or start an agent</li><li>Configure agents or connect AI providers</li><li>Approve, merge, or release anything</li><li>Load plugins or provide remote services</li></ul></div></div>
      <figure class="web-dashboard-figure">
        <img src="../assets/garage-web-dashboard.png" alt="Earlier Builder Garage local dashboard showing project configuration, skill status, workflow status, and recorded activity. The local directory path is blurred." loading="lazy">
        <figcaption>Earlier dashboard view: the path is blurred and the Cursor status has been edited. The current dashboard also includes a guarded configuration editor. GitHub records remain authoritative.</figcaption>
      </figure>
      <h2 id="details">The finer points</h2>
      <div class="notes">
        ${deeper('What has to happen before a merge', `<p><code>Yes → No → Yes</code> means independent approval, not authorization to merge. The originating issue's implementation review remains authoritative; a supplemental PR review is required only when a trigger applies. Automated reviewers are optional input, never a substitute for Agent #2.</p><p>Required checks, deployment-requirement visibility, configured release conditions, human change acceptance, and product-intent acceptance still govern merge. Where practical, user-facing changes are inspected by the human product-intent acceptor. <a href="../learn/gate-map/">See the complete gate map</a></p>`)}
        ${deeper('A local dashboard with guarded configuration editing', `<p>Run <code>garage web</code> from a configured project's root for a browser view of that project. It binds to IPv4 loopback and displays project configuration, skill verification, recorded activity, and workflow status. Paste the separately printed access code into the page, or use <code>garage web --open</code> for a one-time browser bootstrap. Its Configuration view can edit <code>.garage/config.yaml</code>; it validates the changes together, shows one consolidated preview, and saves only after confirmation. It refuses to save if the file changed since the preview. It never commits, pushes, installs skills, or runs a workflow, and is not a background service.</p>`)}
        ${deeper('How workflow status and local history work', `<p>${esc(cli.description)}</p><p>Local workflow history is a private annotation, not review evidence. GitHub issue and PR records are authoritative. <code>garage status</code> reads through authenticated <code>gh</code> and may make a follow-up read for related issues or pull requests. It supports GitHub.com and a GitHub Enterprise Server host declared through <code>GH_HOST</code>; Garage does not independently verify that host. Projects can opt into configured stacked pull requests, but the capability is not verified end to end. Status does not poll, assign agents, or advance work.</p><p>For sole-maintainer pull requests, status can recognize the structured maintainer-acceptance comment when its account, declared acceptor, and PR author match; it does not establish that the account is the sole maintainer or authorized change acceptor.</p>`)}
        ${deeper('Where improvement suggestions go', `<p>A project can use an issue, no backlog, or configured GitHub Discussions categories for non-blocking suggestions. When Discussions is chosen, agents following the canonical skills use authenticated <code>gh</code> to check for duplicates and record observations; they need appropriate repository access. The CLI configures the destination but does not post suggestions or run the workflow. The human Workflow Owner decides their disposition; a discussion does not authorize implementation. Blocking findings and required review evidence remain on the governing issue or pull request.</p><p>Discussions must be enabled and its categories created by a person. Configuration validation checks the form, not whether Discussions is enabled or the categories exist. If the destination is unavailable, the agent reports it and retains the observation in the review record. <a href="../learn/configuration/#github-discussions-as-the-suggestions-backlog">See setup and limitations</a></p>`)}
      </div>
      <div class="upgrade"><div><h2>See it on a real change.</h2><p>Garage in Action follows Builder Garage’s own configuration editor, including where the plan was wrong and what changed.</p></div><a class="button" href="../garage-in-action/">Explore Garage in Action</a></div>
    </section>`
}));
/* Learn: a training schedule sized by the real length of each guide */
const wordsPerMinute = 220;
const minutes = value => Math.max(1, Math.round(value.trim().split(/\s+/).length / wordsPerMinute));
const guideFor = slug => guideFiles.find(([id]) => id === slug);
const read = (slug, why, first = false) => ({ slug, title: guideFor(slug)[1], href: `${slug}/`, time: minutes(text(guideFor(slug)[2])), why, first });
const visit = (href, title, why, kind, first = false) => ({ title, href, why, kind, first });
const walkthrough = readFileSync(resolve(out, 'garage-in-action/index.html'), 'utf8').match(/<main[\s\S]*<\/main>/)[0].replace(/<[^>]*>/g, ' ');
const courses = [
  { id: 'bearings', title: 'Get your bearings', goal: 'Know what Builder Garage is and how the work moves.', stops: [
    visit('../', 'Watch the introduction', 'The whole idea in 72 seconds.', 'Video', true),
    visit('../how-it-works/', 'Tour the workshop', 'Carry one change from discovery to shipping.', 'Interactive', true),
    { ...visit('../garage-in-action/', 'Follow a real change', 'See the decisions, mistakes, and records behind a feature.', '', true), time: minutes(walkthrough) },
    read('principles', 'What the project has settled, and what it’s still testing.'),
    read('history', 'Where these practices came from.')] },
  { id: 'setup', title: 'Set up your garage', goal: 'Get a project configured and your agent equipped.', stops: [
    visit('../get-started/', 'Get started', 'Install, set up, and hand over a first job.', 'Walkthrough', true),
    read('configuration', 'Every project choice, and how to change it safely.'),
    read('manuals', 'Give your agent guidance for your stack.'),
    read('skill-installation', 'Where skills go, and what each status means.'),
    read('operating-environments', 'What works without GitHub, and what doesn’t.'),
    read('build-from-source', 'The full CLI reference, including release and source installs.')] },
  { id: 'agents', title: 'Work with agents', goal: 'Hand work over clearly, and know where each role stops.', stops: [
    read('filling-roles', 'Who can fill each role, alone or on a team.', true),
    read('project-specs', 'Give the work a lasting source of intent.'),
    read('gate-map', 'Every check between an issue and a merge.')] },
  { id: 'evidence', title: 'Prove the work', goal: 'Leave records someone else can check.', stops: [
    read('evidence-grounding', 'Separate what’s verified from what’s assumed.', true),
    read('review-evidence', 'Tie a review to the exact work it covered.'),
    read('stacked-pull-requests', 'Split a large change without losing a check.')] },
  { id: 'contribute', title: 'Contribute', goal: 'Help build Builder Garage itself.', stops: [
    visit('../contribute/', 'See how to take part', 'Discussions, issues, and small corrections.', 'Page', true),
    read('first-contribution', 'One change, from finding an issue to a pull request.')] }
];
const scheduled = new Set(courses.flatMap(course => course.stops.map(stop => stop.slug)));
const unscheduled = guideFiles.filter(([slug]) => !scheduled.has(slug));
if (unscheduled.length) courses.push({ id: 'more', title: 'More guides', goal: 'Newly added guides.', stops: unscheduled.map(([slug]) => read(slug, '')) });
const longest = Math.max(...courses.flatMap(course => course.stops.map(stop => stop.time || 0)));
const total = course => course.stops.reduce((sum, stop) => sum + (stop.time || 0), 0);
const duration = value => value < 60 ? `${value} min` : `${Math.floor(value / 60)} hr${value % 60 ? ` ${value % 60} min` : ''}`;
write('learn', layout({
  title: 'Learn', description: 'Builder Garage guides arranged as short courses: get your bearings, set up a project, work with agents, prove the work, and contribute.', current: 'learn/', depth: '../',
  body: `<section class="board-head"><div class="container">
      <div class="board-intro"><h1>Learn in the open.</h1><p>These are the project’s own guides, arranged as courses. Start with the gold ones, or go straight to what you need.</p></div>
      <nav class="board" aria-label="Courses">${courses.map(course => `<a href="#${course.id}"><strong>${course.title}</strong><span class="lane" aria-hidden="true">${course.stops.map(stop => `<i style="flex-grow:${stop.time || 2}"${stop.first ? ' class="first"' : ''}></i>`).join('')}</span><span class="lane-time">${duration(total(course))} <span class="sr">of </span>reading</span></a>`).join('')}</nav>
    </div></section>
    <section class="courses"><div class="container">${courses.map(course => `<section class="course" id="${course.id}" aria-labelledby="${course.id}-title"><div class="course-head"><h2 id="${course.id}-title">${course.title}</h2><p>${course.goal}</p></div>
      <ol>${course.stops.map(stop => `<li${stop.first ? ' class="first"' : ''}><a href="${stop.href}"><strong>${esc(stop.title)}</strong>${stop.first ? '<em>Start here</em>' : ''}<span>${stop.why}</span></a><span class="stop-time">${stop.time ? `<i style="width:${Math.max(4, Math.round(stop.time / longest * 100))}%"></i>${stop.time} min` : stop.kind}</span></li>`).join('')}</ol></section>`).join('')}
      <p class="course-note">Reading times are estimates from each guide’s length. The guides come from Builder Garage ${esc(version)}.</p></div></section>`
}));
for (const [guideSlug, guideTitle, guidePath] of guideFiles) {
  let markdown = text(guidePath);
  if (guidePath === 'README.md') {
    markdown = markdown
      .replace('and the first published release will be `v0.1.1` ([ADR 0003](docs/adr/0003-release-distribution.md)); none is published yet.', `and [v0.1.1](${repo}/releases/tag/v0.1.1) was the first published release ([ADR 0003](docs/adr/0003-release-distribution.md)).`)
      .replace(/^- \*\*The Windows executables are not yet platform-signed\*\*.*$/m, `- macOS executables are Developer ID signed and notarized starting with [v0.4.0](${repo}/releases/tag/v0.4.0).`)
      .replace(/^- \*\*Windows:\*\* a PowerShell installer follows platform signing.*$/m, '- **Windows:** download and verify a release as [Verifying a release](docs/release-verification.md#windows-powershell) shows.')
      .replace(/^- Windows executables are not yet Authenticode-signed.*\r?\n/m, '')
      .replace(/ macOS `\.pkg` and Windows `\.msi` installers,.*They wait for platform signing\./, '')
      .replace('From `v0.5.0`, macOS releases also carry', 'From `v0.5.1`, macOS releases also carry')
      .replace('macOS `.pkg` packages from `v0.5.0`', 'macOS `.pkg` packages from `v0.5.1`')
      .replace('and shows read-only workflow status only. It does not implement Workbench', 'shows read-only workflow status, provides a local dashboard with guarded configuration editing, and checks for updates on demand. It does not implement Workbench');
  }
  if (guidePath === 'docs/skill-installation.md') {
    markdown = markdown.replace(
      'with no Extra skill, no leftover modified manual, and no collision.',
      'with no Extra skill, no leftover modified manual, and no blocking collision.'
    );
  }
  const body = renderMarkdown(markdown, { source, repo, sha, path: guidePath });
  write(`learn/${guideSlug}`, layout({
    title: guideTitle, description: `Builder Garage guide: ${guideTitle}.`, current: 'learn/', depth: '../../',
    body: `<article class="article"><a class="back" href="../">← Learn</a><h1>${esc(guideTitle)}</h1><p><a href="${repo}/blob/${sha}/${guidePath}">View source ↗</a></p>${guidePath === 'README.md' ? `<p class="callout">This guide reflects the ${esc(version)} source snapshot. Get the current release from <a href="${releaseUrl}">GitHub</a> or <a href="../../download/">Download the CLI</a>.</p>` : ''}<div class="reading">${body}</div></article>`
  }));
}
/* Shop Log: one record per published release, from release-history.json */
const history = loadHistory(resolve(root, 'release-history.json')).releases;
const newest = history.find(item => item.version === releaseVersion);
const lead = newest || history.find(item => !item.prerelease) || history[0];
const published = new Set(history.map(item => item.version));
const longDate = value => new Date(value).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const shownChanges = item => (item.changes?.pull_requests || []).filter(({ title }) => !mentionsSigning(title));
const changeCount = item => shownChanges(item).length;
const leftOut = item => (item.changes?.pull_requests.length || 0) - changeCount(item);
const time = item => `<time datetime="${item.published_at}">${longDate(item.published_at)}</time>`;
const changeTitle = value => esc(value).replace(/`([^`]+)`/g, '<code>$1</code>');
const changeList = (item, level) => groupChanges(shownChanges(item)).map(([name, items]) => `<h${level}${name === 'Breaking changes' ? ' class="breaking"' : ''}>${name}</h${level}>
  <ul class="changes">${items.map(({ number, title }) => `<li>${changeTitle(title)} <a href="${repo}/pull/${number}" aria-label="Pull request ${number}">#${number}</a></li>`).join('')}</ul>`).join('');
// Says where the list came from, and which versions it spans.
const changeSource = item => {
  if (!item.changes) return '<p class="log-source">This is the first version in the log, so there is no earlier version to compare.</p>';
  const { since, unpublished } = item.changes;
  return `<p class="log-source">From the <a href="${repo}/compare/${since}...${item.version}">pull requests merged since ${esc(since)}</a>${published.has(since) ? '' : ', which was tagged but never published'}.${unpublished.length ? ` Includes work tagged as ${unpublished.map(esc).join(' and ')}, which ${unpublished.length === 1 ? 'was' : 'were'} never published.` : ''}${splitNotes(item.notes).news.length ? '' : ' The published notes don’t describe changes.'}${leftOut(item) ? ` ${plural(leftOut(item), 'change')} about publisher signing ${leftOut(item) === 1 ? 'is' : 'are'} not listed here.` : ''}</p>`;
};
const newsSections = (item, headingShift, idPrefix = '') => {
  let omitted = false;
  const html = splitNotes(item.notes).news.map(({ heading, body }) => {
    const part = withoutWindowsSigning(`## ${heading}\n\n${body}`);
    omitted ||= part.omitted;
    return `<section${/breaking/i.test(heading) ? ' class="breaking"' : ''}>${renderNotes(part.markdown, { repo, version: item.version, headingShift, idPrefix })}</section>`;
  }).join('');
  return { html, omitted };
};
const singular = { 'Breaking changes': 'breaking change', Features: 'feature', Fixes: 'fix' };
const countWords = { 'Other changes': 'other' };
// Older releases stay out of the feed, so subscribers are not sent the whole back catalog at once.
const feedStart = 'v0.9.0';
// The release job commits this output only if it passes Git's whitespace check, and notes can contain anything.
const tidy = value => value.replace(/[ \t]+$/gm, '').replace(/^[ \t]+/gm, indent => indent.replace(/ +(?=\t)/g, ''));
const kindTag = item => `<span class="kind kind-${releaseKind(item.version).toLowerCase()}">${releaseKind(item.version)}</span>`;
const pageOf = item => `${item.version}/`;

const entry = item => {
  const news = splitNotes(item.notes).news, count = changeCount(item);
  const groups = groupChanges(shownChanges(item)).map(([name, items]) => `${items.length} ${(items.length === 1 ? singular[name] : null) || countWords[name] || name.toLowerCase()}`);
  return `<article class="entry entry-${releaseKind(item.version).toLowerCase()}" id="${item.version}" data-version="${item.version}" data-changes="${count}">
    <div class="entry-date">${time(item)}</div>
    <div class="entry-body"><h4><a href="${pageOf(item)}">${item.version}</a> ${kindTag(item)}</h4>
      ${news.length ? `<details class="entry-notes"><summary>Read the release notes: ${news.map(section => esc(section.heading)).join(', ')}</summary><div class="log-notes">${newsSections(item, 3, `${item.version}-`).html}</div></details>` : ''}
      ${count ? `<details${count <= 5 ? ' open' : ''}><summary>${plural(count, 'merged change')}${count > 5 ? `: ${groups.join(', ')}` : ''}</summary>${changeList(item, 5)}${changeSource(item)}</details>` : news.length ? '' : `<div class="log-notes">${renderNotes(withoutWindowsSigning(splitNotes(item.notes).intro).markdown, { repo, version: item.version, headingShift: 3 })}</div>`}
    </div></article>`;
};
const months = [];
for (const item of history.filter(other => other !== lead)) {
  const label = new Date(item.published_at).toLocaleDateString('en-US', { year: 'numeric', month: 'long', timeZone: 'UTC' });
  if (months.at(-1)?.label !== label) months.push({ label, items: [] });
  months.at(-1).items.push(item);
}
const mostChanges = Math.max(1, ...history.map(changeCount));
const chart = [...history].reverse().map(item => `<li><a class="bar-${releaseKind(item.version).toLowerCase()}" href="#${item.version}" aria-label="${item.version}, ${longDate(item.published_at)}, ${plural(changeCount(item), 'merged change')}"><span aria-hidden="true">${changeCount(item)}</span><i style="height:${Math.max(3, Math.round(changeCount(item) / mostChanges * 100))}px"></i><b aria-hidden="true">${item.version.slice(1)}</b></a></li>`).join('');
const upgrade = `<h3>Upgrade</h3>${code('npm install -g @buildergarage/garage@latest', 'npm')}${code('brew upgrade --cask bdonaldharris/tap/garage', 'Homebrew')}<p>Installed another way? <a href="../download/">Download the new version</a>. Then refresh the skills in your project:</p>${code('garage skills install\ngarage skills verify')}`;
const leadNews = newsSections(lead, 1, `${lead.version}-`);

write('updates', tidy(layout({
  title: 'Shop Log', description: `Every published Builder Garage release, newest first: what changed, how to upgrade, and how to verify it. Latest: ${releaseVersion}.`, current: 'updates/', depth: '../',
  body: `<section class="log-head"><div class="container"><h1>Shop Log</h1><p>Every published release of Builder Garage, and what went into it.</p>
      ${newest ? '' : `<p class="callout log-stale"><strong>${esc(releaseVersion)} is out, but its entry isn’t here yet.</strong> This log runs through ${lead.version}. <a href="${releaseUrl}">Read about ${esc(releaseVersion)} on GitHub</a>.</p>`}
      <article class="record" id="${lead.version}" data-version="${lead.version}" data-changes="${changeCount(lead)}">
        <header class="record-head"><h2>${lead.version}</h2><p class="stamp">${newest ? 'Latest release' : 'Newest in this log'}</p><p>${time(lead)}<br>${releaseKind(lead.version)} release</p></header>
        <div class="record-changes">${leadNews.html}${changeList(lead, 3)}${changeSource(lead)}<p><a href="${pageOf(lead)}">Read the full record for ${lead.version}</a></p></div>
        <div class="record-service">${newest ? `<p><a class="button" href="../download/">Download ${lead.version}</a></p>${upgrade}` : `<p><a class="button" href="../download/">Download ${esc(releaseVersion)}</a></p>`}</div>
      </article></div></section>
    <section class="content log-history">
      <div class="log-history-head"><div><h2 id="history">Earlier releases</h2><p>Before 1.0, a minor version can change commands, skills, or configuration in ways that break. Patches have added features too, so check either kind.</p></div>
        <div class="since" hidden><label for="since">Which version do you have?</label><select id="since"><option value="">Show every release</option>${history.map(item => `<option value="${item.version}">${item.version}</option>`).join('')}</select><p>Run <code>garage version</code> to check.</p></div></div>
      <p class="since-result" role="status"></p>
      <figure class="log-chart"><figcaption>Changes merged into each release</figcaption><ol tabindex="0" aria-label="Releases, oldest first">${chart}</ol></figure>
      ${months.map(({ label, items }) => `<section class="log-month"><h3>${label}</h3>${items.map(entry).join('')}</section>`).join('')}
      <h2 id="verify">Check a download before you run it</h2>${releaseInfo}
      <h2 id="records">Engineering records</h2>
      <dl class="records">
        <div id="source"><dt><a href="${repo}/commit/${sha}">Website source</a></dt><dd><code>${esc(version)} · ${shortSha}</code> The Library, guides, and counts on this site come from this exact revision, not a live view of GitHub. ${release.revision === sha ? `It is the same revision as the ${esc(releaseVersion)} release.` : `It is not the same revision as the ${esc(releaseVersion)} release, which is <code>${release.revision.slice(0, 7)}</code>.`}</dd></div>
        <div><dt><a href="${repo}/releases">GitHub releases</a></dt><dd>The original record of every release. <a href="${repo}/tags">Version tags</a> also list versions that were never published.</dd></div>
        <div><dt><a href="${repo}/tree/${sha}/docs/adr">Architecture decisions</a></dt><dd>Why the framework is built the way it is.</dd></div>
        <div><dt><a href="../learn/history/">Project history</a></dt><dd>Where these engineering practices came from.</dd></div>
        <div><dt><a href="../rss.xml">RSS feed</a></dt><dd>New releases, starting with ${feedStart}, and changes to the website source revision.</dd></div>
      </dl>
    </section>`
})));
history.forEach((item, index) => {
  const { intro, reference } = splitNotes(item.notes);
  const news = newsSections(item, 0);
  const rest = withoutWindowsSigning([intro, ...reference.map(section => `## ${section.heading}\n\n${section.body}`)].join('\n\n'));
  const [newer, older] = [history[index - 1], history[index + 1]];
  const what = shownChanges(item).slice(0, 3).map(({ title }) => title.replace(/^\w+(?:\([^)]*\))?!?:\s*/, '')).join('; ');
  write(`updates/${item.version}`, layout({
    title: `${item.version} release`, description: `Builder Garage ${item.version}, published ${longDate(item.published_at)}.${what ? ` ${what}.` : ''}`, current: 'updates/', depth: '../../',
    body: `<article class="article release-page"><a class="back" href="../">← Shop Log</a>
      <header><h1>${item.version}</h1>${kindTag(item)}${item.version === releaseVersion ? '<span class="stamp">Latest release</span>' : ''}<p>${esc(item.title)}, published ${time(item)}. <a href="${item.url}">View on GitHub</a></p></header>
      <div class="reading">${news.html}
        ${changeCount(item) ? `<h2 id="merged-changes">Merged changes</h2>${changeList(item, 3)}` : ''}${changeSource(item)}
        <hr>${renderNotes(rest.markdown, { repo, version: item.version })}
        ${news.omitted || rest.omitted ? `<p class="callout">These are the published notes, except for lines about operating-system publisher signing that this site doesn’t reproduce. <a href="${item.url}">Read the complete notes on GitHub</a>.</p>` : ''}</div>
      <nav class="release-nav" aria-label="Other releases">${older ? `<a href="../${pageOf(older)}"><span>Older</span>${older.version}</a>` : ''}${newer ? `<a class="newer" href="../${pageOf(newer)}"><span>Newer</span>${newer.version}</a>` : ''}</nav>
    </article>`
  }));
});
write('contribute', layout({
  title: 'Contribute', description: 'How to contribute to Builder Garage.', depth: '../',
  body: `${pageHead('Help build the Garage.', 'Builder Garage is maintainer-led and community-contributed. GitHub is where changes are proposed and reviewed.')}
    <section class="content"><div class="path-grid">
      <article><h2>Ways to help</h2><p>Share <a href="${repo}/discussions/categories/suggestions">suggestions</a>, <a href="${repo}/discussions/categories/explorations">explorations</a>, or <a href="${repo}/discussions/categories/bugs">suspected bugs</a>, or ask <a href="${repo}/discussions/categories/questions">questions</a>. Search existing discussions and issues first; comment on an existing open discussion rather than duplicating it. These first three categories are Builder Garage's suggestions backlog; Questions is community support, not a backlog destination.</p><p>For a substantive change, start with an issue and wait for a maintainer response. For an existing issue, request assignment and wait before starting. A discussion alone does not authorize implementation.</p><a href="${repo}/issues/new/choose">Open an issue ↗</a><p><a href="../learn/first-contribution/">Your first contribution →</a></p></article>
      <article><h2>How a change moves</h2><p>Open ordinary implementation pull requests against <code>staging</code>; <code>main</code> is the release branch. Substantive changes pass independent engineering review before a pull request, then maintainer approval before merge. Neither replaces the other. External contributors can run implementation and review in separate execution contexts and post both records on the originating issue. A small correction, such as a typo or broken link, may be proposed directly as a pull request without an issue; a maintainer decides whether it is substantive.</p><p>Human product-intent acceptance also applies. Inspecting user-facing results is required when the documented trigger holds. A sole maintainer's own pull request uses the documented explicit-acceptance exception, not a self-approving review.</p><a href="${repo}/blob/${sha}/CONTRIBUTING.md">Read contributing ↗</a></article>
      <article><h2>Project agreements</h2><p>Read the governance, conduct, and security policies before contributing. Report vulnerabilities privately as the security policy directs.</p><p><a href="${repo}/blob/${sha}/GOVERNANCE.md">Governance ↗</a> · <a href="${repo}/blob/${sha}/CODE_OF_CONDUCT.md">Conduct ↗</a> · <a href="${repo}/blob/${sha}/SECURITY.md">Security ↗</a></p></article>
    </div></section>`
}));
write('privacy', layout({
  title: 'Privacy policy', description: 'How buildergarage.app handles website visitor information.', depth: '../',
  body: `${pageHead('Privacy policy', 'How buildergarage.app handles information when you visit this website.')}
    <section class="content">
      <p>Last updated: November 18, 2026</p>
      <h2>Scope</h2>
      <p>This policy covers the buildergarage.app website. Third-party sites, including GitHub, and the Builder Garage CLI have their own practices.</p>
      <h2>Information and hosting</h2>
      <p>This site has no accounts or contact forms. It is hosted by Vercel, which may process information associated with requests, such as IP addresses, browser and device information, and request details, to deliver and secure the site. See <a href="https://vercel.com/legal/privacy-notice">Vercel's privacy notice</a> for its practices.</p>
      <p>Website code does not set cookies or include analytics or advertising trackers. Hosting or security providers may use their own technologies; consult their notices for details.</p>
      <h2>Features in your browser</h2>
      <p>The download page uses browser-provided platform information to suggest an operating system. This selection runs in your browser; the site code does not send it to us. You can choose a different system.</p>
      <p>Library search and filters run in your browser and update the page URL. Search terms may be kept in browser history or shared if you copy the URL, so avoid entering sensitive information. The copy button writes commands to your clipboard when you select it.</p>
      <h2>External sites and downloads</h2>
      <p>Links and CLI downloads may take you to GitHub or another external site, which can receive information about your visit under its own privacy notice. See <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">GitHub's privacy statement</a>.</p>
      <h2>Questions</h2>
      <p>For questions about this policy, <a href="https://github.com/bdonaldharris/buildergarageapp/issues/new/choose">open an issue in the website repository</a>. GitHub issues are public: do not include sensitive or personal information.</p>
    </section>`
}));
write('404', layout({title:'404 - Nothing on this shelf',description:'Page not found.',depth:'/',body:`<section class="page-head"><div><h1>Nothing on this shelf.</h1><p>Page not found. Try the Library or return to the workshop floor.</p><p class="actions"><a class="button" href="/">Home</a><a class="button secondary" href="/library/">Library</a></p></div></section>`}));
copy(resolve(out, '404/index.html'), resolve(out, '404.html'));
const feedItems = history.filter(item => compareVersions(item.version, feedStart) >= 0).slice(0, 20).map(item => {
  const news = newsSections(item, 0), page = `https://buildergarage.app/updates/${item.version}/`;
  const body = `${news.html}${changeList(item, 3)}${changeSource(item)}${news.omitted ? '<p>Lines about operating-system publisher signing are not reproduced here.</p>' : ''}<p><a href="${page}">Full release record</a></p>`;
  // XML cannot carry these control characters, even escaped.
  const xml = value => esc(value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, ''));
  return `<item><title>Builder Garage ${item.version}${item.prerelease ? ' (prerelease)' : ''}</title><link>${page}</link><guid>${page}</guid><pubDate>${new Date(item.published_at).toUTCString()}</pubDate><description>${xml(body)}</description></item>`;
}).join('');
const rss = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Builder Garage Shop Log</title><link>https://buildergarage.app/updates/</link><description>Builder Garage source updates and engineering decisions.</description>${feedItems}<item><title>Library built from ${shortSha}</title><link>${repo}/commit/${sha}</link><guid>${sha}</guid><description>Static library built from the current pinned Builder Garage source.</description></item></channel></rss>`;
writeFileSync(resolve(out,'rss.xml'),tidy(rss)); writeFileSync(resolve(out,'_redirects'), '/* /404.html 404\n');
/* What Find searches. `keys` are other names people use; `about` only breaks a miss. */
const placeKeys = { 'get-started/': 'install setup', 'updates/': 'changelog release notes updates versions', 'library/': 'parts artifacts' };
const guideKeys = { configuration: 'settings config.yaml' };
writeFileSync(resolve(out, 'find.json'), JSON.stringify([
  { title: 'Home', note: 'Welcome to the Garage', url: '' },
  ...places.map(place => ({ title: place.label, note: place.phrase, url: place.url, keys: placeKeys[place.url] })),
  { title: 'Download the CLI', note: releaseVersion, url: 'download/', keys: 'install binary macos linux windows' },
  { title: 'Garage in Action', note: 'A real change, start to finish', url: 'garage-in-action/', keys: 'example' },
  { title: 'Contribute', note: 'Help build the framework', url: 'contribute/' },
  ...artifacts.map(item => ({ title: item.type === 'skills' ? skillJob(item) : manualLabels[item.name] || item.name, note: item.type === 'skills' ? `Skill, ${item.alias}` : item.manual ? 'Manual' : 'Command line', url: item.url.slice(1), keys: `${item.name} ${searchWords[item.name] || ''}`.trim(), about: item.summary })),
  ...guideFiles.map(([slug, title]) => ({ title, note: 'Guide', url: `learn/${slug}/`, keys: guideKeys[slug] })),
  ...history.map(item => ({ title: item.version, note: `Released ${longDate(item.published_at)}`, url: `updates/${item.version}/` }))
]) + '\n');
writeFileSync(resolve(out, 'source.json'), JSON.stringify({ repo, revision: sha, version, goVersion, artifacts, guides: guideFiles.map(([slug, title, path]) => ({ title, path, url: `/learn/${slug}/` })) }, null, 2) + '\n');
console.log(`Built ${artifacts.length} artifacts from ${shortSha} (${version}).`);
