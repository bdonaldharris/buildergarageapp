import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const repository = 'bdonaldharris/builder-garage';
const repo = `https://github.com/${repository}`;
const versionPattern = /^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
const digest = value => createHash('sha256').update(value).digest('hex');

export function compareVersions(a, b) {
  const [, ...x] = a.match(versionPattern), [, ...y] = b.match(versionPattern);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  if (x[3] === y[3]) return 0;
  if (!x[3] || !y[3]) return x[3] ? -1 : 1;
  return x[3].localeCompare(y[3], 'en', { numeric: true });
}

/** Stops on anything malformed, so a partial capture can never be published. */
export function validateHistory(history) {
  if (history.schema !== 1 || history.repository !== repository || !Array.isArray(history.releases) || !history.releases.length) {
    throw new Error('Release history must be a non-empty schema 1 snapshot.');
  }
  const seen = new Set();
  history.releases.forEach((release, index) => {
    const { version, revision, published_at: published, prerelease, url, notes, notes_sha256: hash, changes } = release;
    if (!versionPattern.test(version) || !/^[a-f0-9]{40}$/.test(revision)) throw new Error(`Invalid release version or revision: ${version}`);
    if (seen.has(version)) throw new Error(`Duplicate release: ${version}`);
    seen.add(version);
    if (Number.isNaN(Date.parse(published)) || typeof prerelease !== 'boolean') throw new Error(`Incomplete release record: ${version}`);
    if (url !== `${repo}/releases/tag/${version}`) throw new Error(`Invalid release URL: ${version}`);
    if (typeof notes !== 'string' || digest(notes) !== hash) throw new Error(`Release notes do not match their digest: ${version}`);
    if (index && Date.parse(history.releases[index - 1].published_at) < Date.parse(published)) throw new Error('Releases must be newest first.');
    if (changes !== null) {
      if (!versionPattern.test(changes.since) || !Array.isArray(changes.unpublished) || !Array.isArray(changes.pull_requests)) throw new Error(`Invalid change record: ${version}`);
      for (const { number, title } of changes.pull_requests) {
        if (!Number.isInteger(number) || !title?.trim()) throw new Error(`Invalid pull request in ${version}`);
      }
    }
  });
  return history;
}

export const loadHistory = (path = 'release-history.json') => validateHistory(JSON.parse(readFileSync(path, 'utf8')));

/** Reads every published release and the pull requests merged between them. */
export async function fetchHistory({ previous = null, fetcher = fetch, token = process.env.GITHUB_TOKEN, allowRemoval = false } = {}) {
  async function get(path) {
    const response = await fetcher(`https://api.github.com/repos/${repository}/${path}`, {
      headers: { Accept: 'application/vnd.github+json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) throw new Error(`GitHub release history lookup failed: HTTP ${response.status} for ${path.split('?')[0]}`);
    return response.json();
  }
  async function pages(path, pick = body => body) {
    const all = [];
    for (let page = 1; ; page++) {
      const items = pick(await get(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`));
      if (!Array.isArray(items)) throw new Error(`Unexpected GitHub response for ${path.split('?')[0]}`);
      all.push(...items);
      if (items.length < 100) return all;
    }
  }
  const [rawReleases, tags] = await Promise.all([pages('releases'), pages('tags')]);
  const published = rawReleases.filter(release => !release.draft)
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
  for (const old of previous?.releases || []) {
    if (!allowRemoval && !published.some(release => release.tag_name === old.version)) {
      throw new Error(`${old.version} is in the snapshot but no longer published. Rerun with --allow-removal if that is intended.`);
    }
  }
  const revisions = new Map(tags.filter(tag => versionPattern.test(tag.name)).map(tag => [tag.name, tag.commit.sha]));
  let merged;
  const releases = [];
  for (const release of published) {
    const version = release.tag_name;
    if (!versionPattern.test(version)) throw new Error(`Release tag is not a version: ${version}`);
    const revision = revisions.get(version);
    if (!revision) throw new Error(`No tag found for ${version}`);
    // A tag that was never published reached people in the next release, so count from the last published one.
    const older = [...revisions.keys()].filter(tag => compareVersions(tag, version) < 0 && (release.prerelease || !tag.includes('-'))).sort(compareVersions);
    const isPublished = tag => published.some(item => item.tag_name === tag && (release.prerelease || !item.prerelease));
    const since = older.filter(isPublished).at(-1) || older.at(-1);
    let changes = null;
    if (since) {
      const known = previous?.releases.find(item => item.version === version);
      if (known?.revision === revision && known.changes?.since === since) changes = known.changes;
      else {
        merged ??= (await pages('pulls?state=closed')).filter(pull => pull.merged_at);
        const commits = new Set((await pages(`compare/${since}...${version}`, body => body.commits)).map(commit => commit.sha));
        changes = {
          since,
          unpublished: older.filter(tag => compareVersions(tag, since) > 0),
          // Promotions and branch synchronizations carry changes; they are not changes themselves.
          pull_requests: merged.filter(pull => commits.has(pull.merge_commit_sha) && !/^(?:release\/|main$|staging$)/.test(pull.head.ref))
            .sort((a, b) => a.number - b.number).map(({ number, title }) => ({ number, title: title.trim() }))
        };
      }
    }
    const notes = (release.body || '').replace(/\r\n/g, '\n').trim();
    releases.push({
      version, title: release.name || version, published_at: release.published_at, prerelease: release.prerelease, revision,
      url: `${repo}/releases/tag/${version}`, changes, notes_sha256: digest(notes), notes
    });
  }
  return validateHistory({ schema: 1, repository, releases });
}

// Sections the release workflow repeats in every release. Anything else is treated as news and shown first.
const standing = new Set(['platform trust', 'linux packages', 'macos installer packages', 'provenance', 'verify before you run it']);

/** Splits notes at their own headings, outside code fences. Nothing is renamed, reworded, or dropped. */
export function splitNotes(notes) {
  const sections = [{ heading: '', lines: [] }];
  let fence = '';
  for (const line of notes.split('\n')) {
    const mark = line.match(/^\s{0,3}(`{3,}|~{3,})/)?.[1];
    if (mark && !fence) fence = mark;
    else if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = '';
    const heading = !fence && line.match(/^##\s+(.+?)\s*#*$/)?.[1];
    if (heading) sections.push({ heading, lines: [] });
    else sections.at(-1).lines.push(line);
  }
  const all = sections.map(({ heading, lines }) => ({ heading, body: lines.join('\n').trim() }));
  return {
    intro: all[0].body,
    news: all.slice(1).filter(section => !standing.has(section.heading.toLowerCase())),
    reference: all.slice(1).filter(section => standing.has(section.heading.toLowerCase()))
  };
}

const labels = { feat: 'Features', fix: 'Fixes', perf: 'Performance', docs: 'Documentation' };

/** Groups pull requests by the label their author put in the title. Unlabelled titles stay unlabelled. */
export function groupChanges(pulls) {
  const groups = new Map(['Breaking changes', 'Features', 'Fixes', 'Performance', 'Other changes', 'Documentation', 'Maintenance'].map(name => [name, []]));
  for (const { number, title } of pulls) {
    const [, type, breaking, rest] = title.match(/^(feat|fix|perf|docs|chore|ci|test|build|refactor|style)(?:\([^)]*\))?(!)?:\s*(.+)$/i) || [];
    const name = breaking ? 'Breaking changes' : type ? labels[type.toLowerCase()] || 'Maintenance' : 'Other changes';
    groups.get(name).push({ number, title: (rest || title).replace(/(?:\s*\((?:#\d+(?:,\s*#\d+)*)\))+$/, '') });
  }
  return [...groups].filter(([, items]) => items.length);
}

export const releaseKind = version => {
  const [, , minor, patch, pre] = version.match(versionPattern);
  return pre ? 'Prerelease' : patch !== '0' ? 'Patch' : minor !== '0' ? 'Minor' : 'Major';
};

export const readPrevious = path => existsSync(path) ? loadHistory(path) : null;

// The site does not publish Windows signing copy (see check.mjs). Release pages say when a line is left out.
const windowsSigning = /\b(?:SignPath|Authenticode|SmartScreen|platform[- ]sign(?:ed|ing))\b|\bWindows code-signing\b/i;
export const mentionsSigning = value => windowsSigning.test(value);
export function withoutWindowsSigning(markdown) {
  const lines = markdown.split('\n');
  const kept = lines.filter(line => !mentionsSigning(line));
  return { markdown: kept.join('\n'), omitted: kept.length !== lines.length };
}
