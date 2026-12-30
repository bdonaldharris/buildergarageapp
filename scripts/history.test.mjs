import assert from 'node:assert/strict';
import test from 'node:test';
import { compareVersions, fetchHistory, groupChanges, loadHistory, releaseKind, splitNotes, validateHistory, withoutWindowsSigning } from './history.mjs';
import { renderNotes } from './markdown.mjs';

const repo = 'https://github.com/bdonaldharris/builder-garage';
const sha = number => String(number).padStart(40, '0');
const release = (version, day, extra = {}) => ({ tag_name: version, name: `garage ${version}`, published_at: `2026-01-${String(day).padStart(2, '0')}T00:00:00Z`, draft: false, prerelease: false, body: `Notes for ${version}`, ...extra });
const pull = (number, merge, extra = {}) => ({ number, title: `feat: change ${number}`, merged_at: '2026-01-01T00:00:00Z', merge_commit_sha: sha(merge), head: { ref: 'feature' }, ...extra });

function github({ releases, tags, pulls = [], commits = {}, fail }) {
  const requests = [];
  const fetcher = async url => {
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace('/repos/bdonaldharris/builder-garage/', '');
    requests.push(path);
    if (fail?.(path, searchParams)) return { ok: false, status: 403 };
    const page = list => { const start = (searchParams.get('page') - 1) * 100; return list.slice(start, start + 100); };
    const body = path === 'releases' ? page(releases) : path === 'tags' ? page(tags.map((name, index) => ({ name, commit: { sha: sha(index + 1) } })))
      : path === 'pulls' ? page(pulls) : { commits: page((commits[path.replace('compare/', '')] || []).map(number => ({ sha: sha(number) }))) };
    return { ok: true, json: async () => body };
  };
  return { fetcher, requests };
}

test('follows every page, skips drafts, and matches pull requests by merge commit', async () => {
  const many = Array.from({ length: 130 }, (_, index) => release(`v0.1.${index}`, 1));
  const { fetcher } = github({
    releases: [release('v9.9.9', 5, { draft: true, published_at: null }), release('v0.2.0', 3), ...many], tags: ['v0.2.0', ...many.map(item => item.tag_name)],
    commits: { 'v0.1.129...v0.2.0': Array.from({ length: 150 }, (_, index) => 1000 + index) },
    pulls: [pull(7, 1149), pull(8, 5), pull(9, 1001, { head: { ref: 'release/v0.2.0-rc.1' } }), pull(10, 1002, { merged_at: null })]
  });
  const history = await fetchHistory({ fetcher, token: '' });
  assert.equal(history.releases.length, 131);
  assert.deepEqual(history.releases[0].changes, { since: 'v0.1.129', unpublished: [], pull_requests: [{ number: 7, title: 'feat: change 7' }] });
});

test('credits work tagged but never published to the next published release, and keeps prereleases apart', async () => {
  const { fetcher } = github({ releases: [release('v0.4.0-rc.1', 4, { prerelease: true }), release('v0.3.1', 3), release('v0.2.0', 1)], tags: ['v0.4.0-rc.1', 'v0.3.1', 'v0.3.0', 'v0.2.0'] });
  const [candidate, stable, first] = (await fetchHistory({ fetcher, token: '' })).releases;
  assert.equal(candidate.prerelease, true);
  assert.deepEqual([stable.changes.since, stable.changes.unpublished], ['v0.2.0', ['v0.3.0']]);
  assert.equal(first.changes, null);
});

test('stops rather than returning partial history', async () => {
  const releases = [release('v0.2.0', 2), release('v0.1.0', 1)], tags = ['v0.2.0', 'v0.1.0'];
  await assert.rejects(fetchHistory({ ...github({ releases, tags, fail: path => path === 'pulls' }), token: '' }), /HTTP 403 for pulls/);
  await assert.rejects(fetchHistory({ ...github({ releases, tags: ['v0.2.0'] }), token: '' }), /No tag found for v0.1.0/);
  const previous = await fetchHistory({ ...github({ releases, tags }), token: '' });
  const fewer = github({ releases: releases.slice(0, 1), tags });
  await assert.rejects(fetchHistory({ ...fewer, previous, token: '' }), /no longer published/);
  assert.equal((await fetchHistory({ ...fewer, previous, token: '', allowRemoval: true })).releases.length, 1);
});

test('refreshes edited notes while reusing changes for tags that have not moved', async () => {
  const releases = [release('v0.2.0', 2), release('v0.1.0', 1)], tags = ['v0.2.0', 'v0.1.0'];
  const previous = await fetchHistory({ ...github({ releases, tags, commits: { 'v0.1.0...v0.2.0': [50] }, pulls: [pull(1, 50)] }), token: '' });
  const next = github({ releases: [{ ...releases[0], body: '## What’s new\nMore' }, releases[1]], tags });
  const history = await fetchHistory({ ...next, previous, token: '' });
  assert.match(history.releases[0].notes, /More/);
  assert.equal(history.releases[0].changes.pull_requests.length, 1);
  assert.ok(!next.requests.some(path => path === 'pulls' || path.startsWith('compare/')));
});

test('snapshot validation catches edited notes and misordered releases', () => {
  const edited = structuredClone(loadHistory());
  edited.releases[0].notes += ' changed';
  assert.throws(() => validateHistory(edited), /do not match their digest/);
  const reversed = structuredClone(loadHistory());
  reversed.releases.reverse();
  assert.throws(() => validateHistory(reversed), /newest first/);
});

test('splits notes at their own headings and never hides an unfamiliar one', () => {
  const { intro, news, reference } = splitNotes('Intro\n\n## Breaking changes\nA\n```sh\n## not a heading\n```\n\n## Provenance\nB');
  assert.equal(intro, 'Intro');
  assert.deepEqual(news.map(section => section.heading), ['Breaking changes']);
  assert.match(news[0].body, /## not a heading/);
  assert.deepEqual(reference, [{ heading: 'Provenance', body: 'B' }]);
  assert.deepEqual(splitNotes('Just a sentence.'), { intro: 'Just a sentence.', news: [], reference: [] });
});

test('groups changes only by the label their author wrote', () => {
  const groups = Object.fromEntries(groupChanges([['feat(skills): add X (#1)', 1], ['Add Y', 2], ['fix!: drop Z', 3], ['ci: speed up', 4]].map(([title, number]) => ({ title, number }))));
  assert.deepEqual(groups, { 'Breaking changes': [{ number: 3, title: 'drop Z' }], Features: [{ number: 1, title: 'add X' }], 'Other changes': [{ number: 2, title: 'Add Y' }], Maintenance: [{ number: 4, title: 'speed up' }] });
  assert.deepEqual(['v1.0.0', 'v0.2.0', 'v0.2.1', 'v0.2.0-rc.1'].map(releaseKind), ['Major', 'Minor', 'Patch', 'Prerelease']);
  assert.deepEqual(['v0.10.0', 'v0.9.0', 'v0.10.0-rc.1'].sort(compareVersions), ['v0.9.0', 'v0.10.0-rc.1', 'v0.10.0']);
});

test('renders release notes without running, loading, or breaking on anything in them', () => {
  const html = renderNotes('# T\n<script>alert(1)</script>\n\n<b onclick="x">bold</b> <!-- hidden -->\n\n[bad](javascript:alert(1)) [doc](docs/missing.md) ![shot](https://example.com/a.png)\n\n`a <b>`', { repo, version: 'v1.0.0', headingShift: 2, idPrefix: 'v1.0.0-' });
  assert.doesNotMatch(html, /<script|onclick|javascript:|<img|hidden/);
  assert.match(html, /<h3 id="v1.0.0-t">T<\/h3>/);
  assert.match(html, /bold/);
  assert.ok(html.includes(`href="${repo}/blob/v1.0.0/docs/missing.md"`) && html.includes('<a href="https://example.com/a.png">shot</a>') && html.includes('<code>a &lt;b&gt;</code>'));
  assert.deepEqual(withoutWindowsSigning('- keep\n- Authenticode'), { markdown: '- keep', omitted: true });
});
