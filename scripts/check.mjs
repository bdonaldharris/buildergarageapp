import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { frameworkSource } from './source.mjs';
import { loadRelease } from './release.mjs';
import { loadHistory, splitNotes } from './history.mjs';

const dist = resolve('dist');
const vercel = JSON.parse(readFileSync(resolve('vercel.json'), 'utf8'));
assert.ok(vercel.redirects.some(rule => rule.source === '/index.html' && rule.destination === '/' && rule.permanent === true), 'Legacy homepage URL permanently redirects to root');
const { source, repo, sha } = await frameworkSource(resolve('.'));
const required = ['index.html', 'download/index.html', 'privacy/index.html', 'library/index.html', 'get-started/index.html', 'how-it-works/index.html', 'garage-in-action/index.html', 'assets/garage-web-dashboard.png', '404.html', 'rss.xml', 'site.css', 'site.js', 'source.json'];
for (const file of required) if (!existsSync(resolve(dist, file))) throw new Error(`Missing build output: ${file}`);
const library = readFileSync(resolve(dist, 'library/index.html'), 'utf8');
if (!library.includes('aria-live') || !library.includes('Search the library')) throw new Error('Library accessibility controls missing');
const catalog = JSON.parse(readFileSync(resolve(dist, 'source.json'), 'utf8'));
assert.equal(catalog.revision, sha, 'Catalog must identify the selected source');
const decode = value => value.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const pages = new Map();

function collectPages(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) collectPages(path);
    else if (entry.name.endsWith('.html')) pages.set(path, readFileSync(path, 'utf8'));
  }
}
collectPages(dist);
for (const [path, html] of pages) {
  assert.ok(html.includes('<a class="brand" href="/">'), `Brand links to root homepage: ${path}`);
  const githubCTA = html.match(/<a class="github"[^>]*>/)?.[0];
  assert.ok(githubCTA?.includes('target="_blank"') && githubCTA.includes('rel="noopener noreferrer"') && githubCTA.includes('aria-label="GitHub (opens in a new tab)"'), `GitHub CTA opens a safe, announced new tab: ${path}`);
  assert.ok(!/\bclass="[^"]*\beyebrow\b/.test(html), `Page omits eyebrow labels: ${path}`);
  assert.doesNotMatch(html, /\b(?:SignPath|Authenticode|SmartScreen|platform[- ]sign(?:ed|ing))\b|\bWindows code-signing\b/i, `Page omits Windows signing copy: ${path}`);
  const footer = html.match(/<footer>[\s\S]*?<\/footer>/)?.[0];
  assert.ok(footer?.includes('>Source details</a>'), `Footer links to source details: ${path}`);
  assert.match(footer, /<a href="[^"]*privacy\/">Privacy<\/a>/, `Footer links to privacy policy: ${path}`);
  const footerText = footer.replace(/<[^>]*>/g, '');
  assert.ok(!footerText.includes(sha.slice(0, 7)) && !footerText.includes(catalog.version), `Footer omits repeated provenance: ${path}`);
  const base = new URL(path.slice(dist.length), 'https://site.invalid');
  for (const [tag, href] of html.matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>/g)) {
    const url = new URL(decode(href), 'https://buildergarage.app');
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== 'https://buildergarage.app') {
      assert.ok(tag.includes('target="_blank"') && tag.includes('rel="noopener noreferrer"'), `External link opens safely in a new tab in ${path}: ${href}`);
    } else {
      assert.ok(!tag.includes('target="_blank"'), `Internal and non-web links keep their navigation behavior in ${path}: ${href}`);
    }
  }
  for (const [, raw] of html.matchAll(/<(?:a|link|script|img)\b[^>]*\b(?:href|src)="([^"]+)"/g)) {
    const url = new URL(decode(raw), base);
    if (url.origin === base.origin) {
      let target = resolve(dist, '.' + decodeURIComponent(url.pathname));
      if (!existsSync(target)) throw new Error(`Missing local link in ${path}: ${raw}`);
      if (statSync(target).isDirectory()) target = resolve(target, 'index.html');
      if (!existsSync(target)) throw new Error(`Missing local page in ${path}: ${raw}`);
      if (url.hash && pages.has(target)) {
        const id = decodeURIComponent(url.hash.slice(1));
        if (!pages.get(target).includes(`id="${id}"`)) throw new Error(`Missing fragment in ${path}: ${raw}`);
      }
    } else {
      for (const kind of ['blob', 'tree', 'raw']) {
        const prefix = `${repo}/${kind}/${sha}/`;
        if (url.href.startsWith(prefix)) {
          const target = resolve(source, decodeURIComponent(url.pathname.split(`/${sha}/`)[1]));
          if (!existsSync(target)) throw new Error(`Missing pinned source link in ${path}: ${raw}`);
        }
      }
    }
  }
}

const home = readFileSync(resolve(dist, 'index.html'), 'utf8');
assert.match(home, /<video\b[^>]*\bcontrols\b[^>]*>[\s\S]*?<source src="assets\/builder-garage-full\.mp4" type="video\/mp4">[\s\S]*?<\/video>/, 'Homepage provides video playback controls');
assert.ok(existsSync(resolve(dist, 'assets/builder-garage-full.mp4')), 'Homepage video is included in build output');
const heroVideo = home.match(/<section class="hero"[\s\S]*?<\/section>/)?.[0].match(/<video\b[^>]*>/)?.[0];
assert.ok(heroVideo?.includes('preload="none"') && !heroVideo.includes('autoplay'), 'Hero video waits for the visitor before loading or playing');
const poster = heroVideo.match(/poster="([^"]+)"/)?.[1];
assert.ok(poster && existsSync(resolve(dist, poster)), 'Hero video poster is included in build output');
assert.equal([...home.matchAll(/<video\b/g)].length, 1, 'Homepage has one video');
assert.ok(!home.includes('npm install'), 'Installation lives on Getting Started, not the homepage');
assert.doesNotMatch(home, /\bfoundation stage\b/i, 'Homepage omits the Foundation stage badge');
const homeResources = home.match(/<ul class="resources">[\s\S]*?<\/ul>/)?.[0];
assert.ok(home.includes('<h2>Open the parts bin.</h2>') && homeResources, 'Homepage has a parts bin section');
for (const [type, name] of [['cli', 'CLI'], ['skills', 'Skills'], ['manuals', 'Manuals']]) {
  assert.ok(homeResources.includes(`href="library/?type=${type}"`) && homeResources.includes(`>${name}</span>`), `Homepage links to ${name} category`);
}
assert.equal([...homeResources.matchAll(/class="resource"/g)].length, 3, 'Homepage has exactly three resource categories');
assert.ok(!home.includes('Current source revision'));
assert.ok(!library.includes('Generated from Builder Garage') && !library.includes('Built from'));
assert.doesNotMatch(library, /class="(?:artifact|detail-panel|detail-placeholder)\b|class="resource-row selected"/, 'The Library has no inline details or preselected resource');
const gettingStarted = readFileSync(resolve(dist, 'get-started/index.html'), 'utf8');
assert.ok(!gettingStarted.includes('Verified against'));
for (const path of ['framework', 'artifacts']) {
  assert.ok(gettingStarted.includes(`class="bay" href="#${path}"`) && gettingStarted.includes(`<section class="bay-floor" id="${path}"`), `Getting Started offers the ${path} path without JavaScript`);
}
for (const artifact of catalog.artifacts.filter(a => a.type !== 'cli')) {
  assert.ok(gettingStarted.includes(`href="..${artifact.url}"`), `Getting Started links to ${artifact.name}`);
}
assert.ok(gettingStarted.includes('~/.cursor/skills') && gettingStarted.includes('~/.warp/skills') && gettingStarted.includes('Cursor and Warp desktop have no path override'), 'Getting Started documents Cursor and Warp target paths');
assert.ok(gettingStarted.includes('<th>Copilot app</th><td><code>.github/skills</code> (project)') && gettingStarted.includes('Copilot app is project-scoped'), 'Getting Started documents the Copilot app target');
assert.ok(gettingStarted.includes('brew tap bdonaldharris/tap') && gettingStarted.includes('brew trust --tap bdonaldharris/tap') && gettingStarted.includes('brew install --cask bdonaldharris/tap/garage') && gettingStarted.includes('#homebrew-macos-and-linux'), 'Getting Started provides Homebrew installation instructions');
assert.ok(gettingStarted.includes('Warp desktop identity is reported as Unverified') || gettingStarted.includes('its desktop identity is reported as Unverified'), 'Getting Started explains Warp desktop identity limits');
assert.ok(gettingStarted.includes('Identical Garage-managed peer copies can coexist') && gettingStarted.includes('unmanaged peer copies remain blocking collisions'), 'Getting Started distinguishes coexistence from blocking collisions');
assert.ok(gettingStarted.includes('Existing placeholder authorities fail validation') && gettingStarted.includes('including companion settings'), 'Getting Started describes configuration changes');
assert.ok(gettingStarted.includes('an issue, choose none, or configure GitHub Discussions categories') && gettingStarted.includes('v0.8.0 or later'), 'Getting Started explains the optional Discussions destination and minimum version');
assert.ok(gettingStarted.includes('not whether they exist or Discussions is enabled') && gettingStarted.includes('../learn/configuration/#github-discussions-as-the-suggestions-backlog'), 'Getting Started describes offline validation and links to setup');
const learn = readFileSync(resolve(dist, 'learn/index.html'), 'utf8');
for (const guide of catalog.guides) {
  assert.ok(learn.includes(`href="..${guide.url}"`) || learn.includes(`href="${guide.url.replace('/learn/', '')}"`), `Learn lists ${guide.url}`);
}
assert.ok([...learn.matchAll(/<nav class="board"[\s\S]*?<\/nav>/g)][0][0].match(/href="#/g).length === [...learn.matchAll(/<section class="course" id=/g)].length, 'The Learn schedule links to every course');
assert.ok(!learn.includes('<small>'), 'Guide listings omit repository paths and redundant labels');
for (const guide of catalog.guides) {
  const html = readFileSync(resolve(dist, '.' + guide.url, 'index.html'), 'utf8');
  const header = html.split('<div class="reading">')[0];
  const visible = header.replace(/<[^>]*>/g, '');
  assert.ok(!visible.includes(guide.path) && !visible.includes(sha.slice(0, 7)), `Guide header omits provenance: ${guide.title}`);
  assert.ok(header.includes(`${repo}/blob/${sha}/${guide.path}`), `Guide keeps pinned source link: ${guide.title}`);
}
const updates = readFileSync(resolve(dist, 'updates/index.html'), 'utf8');
assert.ok(updates.includes(`${catalog.version} · ${sha.slice(0, 7)}`) && updates.includes('<div id="source">'), 'Shop Log retains snapshot provenance');
const history = loadHistory();
const latest = loadRelease().version;
for (const [index, item] of history.releases.entries()) {
  const page = readFileSync(resolve(dist, 'updates', item.version, 'index.html'), 'utf8');
  assert.ok(updates.includes(`id="${item.version}"`) && updates.includes(`href="${item.version}/"`), `Shop Log lists and links ${item.version}`);
  assert.ok(page.includes(item.url) && page.includes(item.published_at), `Release page cites its published record: ${item.version}`);
  assert.equal(page.includes('Latest release'), item.version === latest, `Only the latest release is marked latest: ${item.version}`);
  for (const { heading } of splitNotes(item.notes).reference) assert.ok(page.includes(`>${heading}</h2>`), `Release page keeps ${heading}: ${item.version}`);
  if (index > 1) assert.ok(updates.indexOf(`id="${item.version}"`) > updates.indexOf(`id="${history.releases[index - 1].version}"`), 'Shop Log runs newest first');
}
assert.equal(updates.includes('entry isn’t here yet'), !history.releases.some(item => item.version === latest), 'Shop Log says when it is behind the latest release');
const feed = readFileSync(resolve(dist, 'rss.xml'), 'utf8');
assert.ok(feed.includes(`<guid>${sha}</guid>`), 'RSS keeps the website source item');
const feedReleases = [...feed.matchAll(/<guid>https:\/\/buildergarage\.app\/updates\/(v[^/]+)\/<\/guid><pubDate>([^<]+)</g)];
assert.ok(feedReleases.length && feedReleases.length <= 20, 'RSS lists a bounded number of releases');
for (const [, tag, date] of feedReleases) {
  const item = history.releases.find(release => release.version === tag);
  assert.ok(item && Date.parse(date) === Math.floor(Date.parse(item.published_at) / 1000) * 1000, `RSS release matches its published record: ${tag}`);
}
assert.ok(!feedReleases.some(([, tag]) => tag === 'v0.8.1'), 'RSS does not send older releases to subscribers');
const script = readFileSync(resolve(dist, 'site.js'), 'utf8');
assert.deepEqual(script.match(/fetch\([^\n]*/g), ['fetch(`${head.dataset.root}find.json`);'], 'The site requests only its own Find index at runtime');
const findIndex = JSON.parse(readFileSync(resolve(dist, 'find.json'), 'utf8'));
for (const { title, note, url } of findIndex) assert.ok(title && note && existsSync(resolve(dist, url, 'index.html')), `Find entry leads to a page: ${title}`);
const findable = new Set(findIndex.map(({ url }) => url));
assert.equal(findable.size, findIndex.length, 'Find lists each page once');
assert.equal(new Set(findIndex.map(({ title }) => title)).size, findIndex.length, 'Find entries have distinct names');
for (const url of [...catalog.artifacts.map(item => `library/${item.type}/${item.name}/`), ...catalog.guides.map(guide => guide.url.slice(1)), ...history.releases.map(item => `updates/${item.version}/`)]) assert.ok(findable.has(url), `Find includes ${url}`);
for (const [path, html] of pages) {
  const header = html.match(/<header class="site-head"[\s\S]*?<\/header>/)?.[0] || '';
  const [bar, directory] = [...header.matchAll(/<nav [\s\S]*?<\/nav>/g)].map(match => match[0]);
  assert.equal(bar?.match(/<li/g).length, 5, `Header lists every section: ${path}`);
  assert.equal(directory?.match(/<li/g).length, 6, `Phone directory lists Home and every section: ${path}`);
  assert.ok((bar.match(/aria-current/g) || []).length <= 1, `At most one section is current: ${path}`);
}
for (const [path, html] of pages) assert.ok(/<a [^>]*href="[^"]*updates\/"[^>]*>Shop Log<\/a>/.test(html), `Primary navigation links to the Shop Log: ${path}`);
const cliDetail = readFileSync(resolve(dist, 'library/cli/garage/index.html'), 'utf8');
for (const [label, html] of [['Getting Started', gettingStarted], ['CLI detail', cliDetail]]) {
  assert.ok(html.includes('<pre>npm install -g @buildergarage/garage</pre>') && html.includes('Node.js 20 or later'), `Copyable npm install guidance is present on ${label}`);
}
assert.ok(gettingStarted.includes(`git checkout ${sha}`) && cliDetail.includes(`git checkout ${sha}`), 'Source build commands retain the exact revision');
const howItWorks = readFileSync(resolve(dist, 'how-it-works/index.html'), 'utf8');
for (const id of ['workbench', 'crew', 'manuals', 'inspection', 'shipping', 'stage-discover', 'stage-ready', 'stage-implement', 'stage-inspect', 'stage-correct', 'stage-pause', 'stage-ship']) {
  assert.match(howItWorks, new RegExp(`<li class="(?:station|stage)" id="${id}"(?![^>]*\\bhidden)`), `How It Works explains ${id} without JavaScript`);
}
assert.ok(howItWorks.includes('it does not orchestrate it'), 'How It Works separates guidance from orchestration');
assert.ok(home.includes('href="garage-in-action/"') && howItWorks.includes('href="../garage-in-action/"'), 'Home and How It Works link to the walkthrough');
assert.ok(howItWorks.includes('reviewer, and knowledge'), 'How It Works includes the knowledge Technician');
assert.ok(howItWorks.includes('agents following the canonical skills use authenticated') && howItWorks.includes('The CLI configures the destination but does not post suggestions or run the workflow'), 'How It Works distinguishes agent and CLI responsibilities');
assert.ok(howItWorks.includes('a discussion does not authorize implementation') && howItWorks.includes('Blocking findings and required review evidence remain on the governing issue or pull request'), 'How It Works preserves decisions and review evidence boundaries');
assert.ok(howItWorks.includes('the agent reports it and retains the observation in the review record'), 'How It Works describes an unavailable suggestions destination');
const contribute = readFileSync(resolve(dist, 'contribute/index.html'), 'utf8');
for (const category of ['suggestions', 'explorations', 'bugs', 'questions']) {
  assert.ok(contribute.includes(`${repo}/discussions/categories/${category}`), `Contribute links to ${category} discussions`);
}
assert.ok(contribute.includes('Questions is community support, not a backlog destination') && contribute.includes('A discussion alone does not authorize implementation'), 'Contribute distinguishes community questions and implementation authority');
assert.ok(contribute.includes('may be proposed directly as a pull request without an issue') && contribute.includes('Report vulnerabilities privately'), 'Contribute preserves small-correction and security routes');
const inAction = readFileSync(resolve(dist, 'garage-in-action/index.html'), 'utf8');
for (const record of ['issues/253#issuecomment-7320624457', 'issues/253#issuecomment-7320809102', 'issues/257#issuecomment-7320770097', 'issues/257#issuecomment-7321065410', 'pull/258', 'pull/259', 'issues/216', 'issues/255#issuecomment-7319293891', 'issues/255#issuecomment-7319381395', 'issues/255#issuecomment-7319598769']) {
  assert.ok(inAction.includes(`${repo}/${record}`), `Walkthrough links to evidence: ${record}`);
}
assert.ok(inAction.includes('A separate example: review leads to correction') && inAction.includes('not a claim about the history above'), 'Walkthrough distinguishes separate and illustrative material');
assert.ok(inAction.includes('did not orchestrate these activities') && inAction.includes('local history is an annotation'), 'Walkthrough preserves workflow and evidence boundaries');
assert.ok(howItWorks.includes('garage web') && howItWorks.includes('IPv4 loopback') && howItWorks.includes('one-time browser bootstrap'), 'Dashboard documentation describes its start and access boundaries');
assert.ok(howItWorks.includes('guarded configuration editing') && howItWorks.includes('consolidated preview') && howItWorks.includes('file changed since the preview'), 'Dashboard documentation describes guarded configuration saves');
assert.ok(!howItWorks.includes('read-only dashboard') && !howItWorks.includes('writes no project data'), 'Dashboard documentation does not incorrectly claim all views are read-only');
assert.ok(howItWorks.includes('assets/garage-web-dashboard.png') && howItWorks.includes('directory path is blurred'), 'Dashboard page includes the redacted visual with descriptive alt text');
assert.ok(howItWorks.includes('Cursor status has been edited'), 'Dashboard caption discloses the illustrative status edit');
assert.ok(howItWorks.includes('current dashboard also includes a guarded configuration editor'), 'Dashboard caption identifies the screenshot as an earlier view');
const skillGuide = readFileSync(resolve(dist, 'learn/skill-installation/index.html'), 'utf8');
assert.ok(skillGuide.includes('warp-desktop') && skillGuide.includes('~/.warp/skills') && skillGuide.includes('Unverified'), 'Skill guide describes Warp desktop support and identity limits');
assert.ok(skillGuide.includes('no blocking collision') && !skillGuide.includes('no leftover modified manual, and no collision.'), 'Skill guide distinguishes blocking collisions from coexistence');
const configurationGuide = readFileSync(resolve(dist, 'learn/configuration/index.html'), 'utf8');
assert.ok(configurationGuide.includes('id="github-discussions-as-the-suggestions-backlog"') && configurationGuide.includes('does not check that Discussions is enabled'), 'Configuration guide includes Discussions and offline validation limits');
const release = loadRelease();
const releaseUrl = `${repo}/releases/tag/${release.version}`;
for (const page of ['download/index.html', 'learn/build-from-source/index.html']) {
  const html = readFileSync(resolve(dist, page), 'utf8');
  assert.ok(html.includes(`href="${releaseUrl}"`), `Published binaries are discoverable: ${page}`);
  assert.ok(!/no release is published yet|none is published yet|first published release will be|not a published binary release|published binary releases and installation packages do not|release automation are not available yet/i.test(html), `Release availability is current: ${page}`);
}
const sourceGuide = readFileSync(resolve(dist, 'learn/build-from-source/index.html'), 'utf8');
assert.ok(sourceGuide.includes('can also change the project&#39;s settings') && sourceGuide.includes('one consolidated preview'), 'Source guide describes guarded dashboard configuration editing');
assert.ok(!sourceGuide.includes('shows read-only workflow status only'), 'Source guide does not mischaracterize current CLI capabilities');
assert.doesNotMatch(sourceGuide, /From <code>v0\.5\.0<\/code>, macOS releases also carry|macOS <code>\.pkg<\/code> packages from <code>v0\.5\.0<\/code>/, 'Source guide does not claim macOS packages were published in v0.5.0');
assert.doesNotMatch(sourceGuide, /Windows[^<\n]{0,100}(?:Authenticode|SmartScreen|platform.?signing|publisher trust)|(?:Authenticode|SmartScreen|publisher trust)[^<\n]{0,100}Windows/i, 'Source guide omits Windows-signing discussion');
const howStatus = howItWorks;
assert.ok(howStatus.includes('GH_HOST') && howStatus.includes('does not independently verify that host'), 'Status documentation describes supported GitHub hosts');
assert.ok(howStatus.includes('not verified end to end') && howStatus.includes('structured maintainer-acceptance comment'), 'Status documentation describes stack readiness and maintainer acceptance limits');
for (const slug of ['stacked-pull-requests', 'operating-environments', 'evidence-grounding']) {
  assert.ok(existsSync(resolve(dist, 'learn', slug, 'index.html')), `Source-backed guide is published: ${slug}`);
  assert.ok(readFileSync(resolve(dist, 'learn', slug, 'index.html'), 'utf8').includes(`${repo}/blob/${sha}/`), `Source-backed guide links to the pinned source: ${slug}`);
}
for (const html of [gettingStarted, updates, readFileSync(resolve(dist, 'library/cli/garage/index.html'), 'utf8'), readFileSync(resolve(dist, 'download/index.html'), 'utf8')]) {
  assert.ok(html.includes('Gatekeeper'), 'Binary guidance discloses macOS trust limitations');
  assert.ok(html.includes('docs/release-verification.md'), 'Binary guidance links to verification instructions');
}
for (const [label, html] of [['Getting Started', gettingStarted], ['CLI detail', cliDetail], ['Download', readFileSync(resolve(dist, 'download/index.html'), 'utf8')]]) {
  assert.ok(html.includes('type -a garage') && html.includes('which garage') && html.includes('#unexpected-version-after-installation'), `${label} explains PATH conflicts`);
}
assert.ok(gettingStarted.includes('--allow-shadow') && cliDetail.includes('--allow-shadow'), 'Source installation guidance explains shadow detection');
const download = readFileSync(resolve(dist, 'download/index.html'), 'utf8');
assert.ok(download.includes('<fieldset class="os-selector" hidden>') && !download.includes('id="download-os"'), 'OS choices are enhanced without hiding downloads when JavaScript is unavailable');
for (const os of ['windows', 'macos', 'linux']) {
  const platform = download.match(new RegExp(`<section class="download-platform" data-platform="${os}">([\\s\\S]*?)</section>`))?.[1];
  assert.ok(platform, `Download options are grouped for ${os}`);
  assert.equal(platform.includes('npm install -g @buildergarage/garage'), os !== 'windows', `npm install guidance matches supported platforms: ${os}`);
  assert.equal(platform.includes('brew install --cask bdonaldharris/tap/garage'), os !== 'windows', `Homebrew cask guidance matches supported platforms: ${os}`);
  if (os !== 'windows') {
    assert.ok(platform.includes('brew trust --tap bdonaldharris/tap') && platform.includes('#homebrew-macos-and-linux'), `Homebrew guidance uses the documented tap and verification guide: ${os}`);
  }
}
for (const asset of release.assets) assert.ok(download.includes(`href="${asset.url}"`), `Download page links to ${asset.name}`);
if (release.assets.some(asset => asset.name.endsWith('.pkg'))) {
  assert.ok(download.includes('/usr/local/bin') && download.includes('/usr/local/lib/buildergarage'), 'macOS package install paths are disclosed');
  assert.ok(download.includes('uninstall helper before switching'), 'macOS package uninstall guidance is visible');
}
assert.ok(download.includes(`${repo}/commit/${release.revision}`) && download.includes(`${repo}/commit/${sha}`), 'Release and source provenance are shown');

const fontStylesheet = resolve(dist, 'assets/fonts/fonts.css');
const fonts = readFileSync(fontStylesheet, 'utf8');
for (const [, file] of fonts.matchAll(/url\(['"]?([^'")]+)['"]?\)/g)) {
  const font = readFileSync(new URL(file, `file://${fontStylesheet}`));
  if (font.subarray(0, 4).toString() !== 'wOF2') throw new Error(`Invalid WOFF2 font: ${file}`);
}

const sourceSkills = readdirSync(resolve(source, 'skills')).filter(name => existsSync(resolve(source, 'skills', name, 'SKILL.md')));
const sourceManuals = readdirSync(resolve(source, 'manuals')).filter(name => name.endsWith('.md') && name !== 'README.md');
assert.equal(catalog.artifacts.filter(a => a.type === 'skills').length, sourceSkills.length);
assert.equal(catalog.artifacts.filter(a => a.type === 'manuals').length, sourceManuals.length);
for (const artifact of catalog.artifacts.filter(a => a.type !== 'cli')) {
  assert.ok(library.includes(`href="../downloads/${artifact.name}.${artifact.type === 'skills' ? 'zip' : 'md'}" download`), `The Library offers a direct download: ${artifact.name}`);
}
const resourceLinks = new Set([...library.matchAll(/<a class="resource-row"[^>]*\bhref="([^"]+)"/g)].map(([, href]) => href));
assert.equal(resourceLinks.size, catalog.artifacts.length, 'The Library links to a detail page for each resource');
for (const artifact of catalog.artifacts) {
  assert.ok(existsSync(resolve(source, artifact.path)), `Artifact source exists: ${artifact.path}`);
  assert.ok(resourceLinks.has(artifact.url), `Resource row links to the detail page: ${artifact.name}`);
  const detail = readFileSync(resolve(dist, '.' + artifact.url, 'index.html'), 'utf8');
  const technical = detail.match(/<details class="technical-details">[\s\S]*?<\/details>/)?.[0];
  assert.ok(technical?.includes('<dt>Source revision</dt>'), `Revision is collapsed by default: ${artifact.name}`);
  assert.ok(!detail.includes('<dt>Type</dt>'), `Artifact omits redundant type description: ${artifact.name}`);
  const primary = detail.replace(technical, '');
  if (artifact.type === 'skills') {
    assert.ok(detail.includes('Warp desktop') && detail.includes('~/.warp/skills') && detail.includes('Unverified'), `Skill detail describes Warp desktop: ${artifact.name}`);
    assert.ok(detail.includes('Identical Garage-managed peer copies can coexist') && detail.includes('blocking collisions'), `Skill detail explains collision behavior: ${artifact.name}`);
    assert.ok(technical.includes('<dt>Files</dt>') && !primary.includes('<dt>Files</dt>'), `File inventory is collapsed: ${artifact.name}`);
    assert.ok(primary.includes(`<dt>Technician role</dt><dd>${artifact.role}</dd>`), `Role stays visible: ${artifact.name}`);
  } else {
    assert.ok(primary.includes(artifact.type === 'manuals' ? `<dt>Status</dt><dd>${artifact.role}</dd>` : '<dt>Requirement</dt>'), `Usage metadata stays visible: ${artifact.name}`);
  }
  assert.ok(detail.includes(artifact.sourceUrl), `Artifact links to its pinned source: ${artifact.name}`);
  if (artifact.type === 'skills') {
    const sourceFile = readFileSync(resolve(source, artifact.path), 'utf8');
    const role = sourceFile.match(/^\s+garage-role:\s*(\S+)/m)?.[1];
    assert.equal(artifact.role, role, `Role comes from source metadata: ${artifact.name}`);
    const directory = resolve(source, 'skills', artifact.name);
    for (const file of readdirSync(directory, { recursive: true })) {
      if (!statSync(resolve(directory, file)).isFile()) continue;
      const actual = execFileSync('unzip', ['-p', resolve(dist, 'downloads', `${artifact.name}.zip`), `${artifact.name}/${file}`]);
      assert.deepEqual(actual, readFileSync(resolve(directory, file)), `Download preserves ${artifact.name}/${file}`);
    }
  } else if (artifact.type === 'manuals') {
    assert.deepEqual(readFileSync(resolve(dist, 'downloads', `${artifact.name}.md`)), readFileSync(resolve(source, artifact.path)));
  }
}
console.log(`Checked ${pages.size} pages and ${catalog.artifacts.length} artifacts against ${sha.slice(0, 7)}.`);
