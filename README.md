# buildergarage.app

Static public website for Builder Garage. The site is generated from the GitHub revision pinned in `framework-source.json`, not a hand-maintained artifact catalog.

## Build

```sh
npm ci
npm run build
```

Use Node.js 20 or newer, plus `tar`, `zip`, and `unzip` (`unzip` is used by checks). The first build downloads the pinned source archive from GitHub over HTTPS and caches it under `.cache/framework/<revision>/`. Subsequent builds reuse that snapshot. Download failures stop the build; the generator does not fall back to another revision. Go is needed to build the framework CLI, not this website.

To preview a local framework checkout instead:

```sh
BUILDER_GARAGE_SOURCE=/absolute/path/to/builder-garage npm run build
```

The build displays the source revision and version, reads the Go requirement from `go.mod`, parses skill and manual frontmatter (including Technician roles), produces permanent artifact pages and source-backed guides, and creates skill ZIPs and exact manual Markdown downloads. `dist/source.json` records the generated catalog and its provenance. `dist/` is deployable as a static Vercel site.

## Updating the framework snapshot

Resolve the upstream release tag or `main` branch to a full commit SHA and update `revision` and `version` in `framework-source.json`; use `main` as the version only for a branch snapshot. Review the upstream README, CLI commands, configuration and skill-installation contracts, manuals, Crew roles, review evidence, and contribution process against the summaries in `scripts/build.mjs`. Catalog counts, roles, descriptions, downloads, guides, and the Go requirement come from the snapshot; editorial capability summaries still require this review.

The current verified source snapshot is `v0.9.0` (`59503800285cf5b4e352f68455c925677aa46f5b`), including a loopback dashboard with guarded configuration editing, five user-scope skill targets and the project-scoped Copilot app target, optional configured stacked pull requests, nine reusable skills, and nine technology manuals. Projects can configure GitHub Discussions categories for suggestions; agents use `gh` to record them, while the CLI validates configuration form without checking the remote categories. The site also publishes the source's evidence-grounding, operating-environments, and stacked-pull-requests guides. The snapshot is pinned independently of the CLI release listed in `release.json`. Agent orchestration, AI-provider connections, plugins, libraries, adapters, and SDKs are not implemented in this snapshot.

## CLI releases

Getting Started, the CLI Library entry, and macOS and Linux download sections show `npm install -g @buildergarage/garage` for Node.js 20 or later. Getting Started, the CLI Library entry, and Downloads also provide Homebrew cask commands for macOS and Linux. Downloads includes signed macOS `.pkg` installers, Linux packages, and Windows ZIP archives.

The download page reads `release.json`, a checked-in manifest of the latest stable CLI release, its tagged commit, and GitHub asset URLs. Run `node scripts/update-release.mjs` to refresh it from the GitHub API; use `GITHUB_TOKEN` if unauthenticated API limits are a concern. The updater refuses missing archives, checksum/signature assets, incomplete Linux or macOS package pairs, or invalid asset URLs rather than publishing partial downloads. The manifest does not update the separate `framework-source.json` pin. Check the linked release notes for macOS signing and notarization status; the manifest does not infer signing.

The download page presents operating systems as selectable controls, defaulting to a detected desktop OS when possible. All downloads remain visible when the OS is unknown or JavaScript is unavailable.

`.github/workflows/update-release.yml` runs daily at 06:17 UTC and can also be started manually. It refreshes both `release.json` and the Shop Log's `release-history.json`. When either changes, it validates the site, commits both files and tracked generated output, and pushes to `main`, allowing the Vercel Git integration to deploy. It requires Actions `contents: write` permission and a branch that permits the workflow token to push. GitHub schedules are best effort; API, validation, push, or deployment failures require attention in the Actions or Vercel dashboard. A GitHub Actions bot push must be accepted by the connected Vercel project.

Run `npm run check` before publishing. It checks Markdown rendering, generated links and fragments, source references, fonts, catalog metadata, and the contents of downloads against the selected framework snapshot.

## Shop Log

`/updates/` (labelled Shop Log) lists every published CLI release, with a page for each at `/updates/<version>/`. Both are built from `release-history.json`, a checked-in snapshot of GitHub Releases. Nothing in it is written by hand: refresh it with `node scripts/update-history.mjs`, optionally with `GITHUB_TOKEN` set. Builds and visitors never call GitHub for it.

For each release the snapshot stores the published notes with their digest, the tagged commit, and the pull requests merged since the previous published release. Pull requests are matched by merge commit, not by numbers in commit messages. Changes tagged but never published appear under the next published release. Prereleases are included and marked; drafts are not.

The updater writes nothing unless every page of results was fetched and validated, and stops if a captured release has disappeared (`--allow-removal` accepts that). Note sections the release workflow repeats every time are shown as reference material; any other heading is shown first, unchanged. Pull requests are grouped only by the label in their own title. When `release.json` is newer than the snapshot, the page says so instead of calling an older release the latest. Lines about operating-system publisher signing are left out, and each affected page says so.

The scheduled workflow refreshes this snapshot daily, so new releases and edited notes appear within about a day. If only the history refresh fails, the last good snapshot stays, the manifest still updates, and the run is marked failed.

`rss.xml` has one item per release from v0.9.0 on (the newest 20), each linked to its Shop Log page, plus the website source item. An item's `guid` is its page address and must not change, or readers will show it again.

## Navigation

The header keeps plain section names. A sign with the section's phrase hangs under the current one, and lowers under any other on hover or keyboard focus. Page headings need about 45 pixels of clear space under the header for it. Below 1024 pixels the header becomes a full-screen directory, a `<details>` element that also works without JavaScript. Labels and phrases live in one list, `places`, in `scripts/build.mjs`.

Find (Command-K or Control-K) searches `find.json`, which the build generates from the same skills, manuals, guides, and releases as the pages. The browser requests it only when Find opens, and it is the site's only runtime request. New skills, manuals, guides, and releases appear in it automatically.

## Site design

Edit `site.css` for the sectioned stylesheet, `site.js` for interactions, and `scripts/build.mjs` for page markup, then rebuild. Treat `dist/` as generated output.

Brand images and self-hosted Latin-subset Archivo, Inter, and JetBrains Mono fonts live in `assets/` and are copied into each build. Font faces use `font-display: swap`; the display and body faces used above the fold are preloaded. Font licenses are included in `assets/fonts/OFL-*.txt`. No external font service or temporary handoff directory is required.

The homepage leads with a prominent centered logo above the headline and the introductory video, followed by a five-step workflow. The video shows `assets/builder-garage-poster.webp` and downloads only when played. Getting Started owns installation: two garage doors choose between setting up the framework and taking individual parts, `#framework` and `#artifacts` open each one, and both paths show without JavaScript. Skills that never cite a configuration extension point are listed there as working on their own; the build derives that from the source snapshot. Home and How It Works link to Garage in Action, a source-linked account of the configuration editor's development with a separate correction example. Open shop-floor columns and ruled adoption paths lead to CLI, Skills, and Manuals category links that open the corresponding Library filter. How It Works explains the on-demand local dashboard and its guarded configuration editor, alongside an earlier redacted screenshot clearly identified as such.

Page and section headings establish hierarchy without eyebrow labels. Workflow step numbers, status badges, and artifact tags remain functional UI.

How It Works carries one example change through five illustrated shop areas. The stages are plain HTML in document order; `site.js` turns them into a walkthrough with corrections, re-review, and the three-cycle pause. It illustrates the documented workflow and must not imply that the CLI runs it.

The Library is a searchable, filterable resource list. Skills are grouped by engineering task (from their Technician role) and manuals sit on a shelf. CLI, skill, and manual rows all open their own detail page in the same tab. Counts, descriptions, setup requirements, and example prompts come from the framework source. Friendly names, search words, and manual covers are short lookup tables in `scripts/build.mjs`; a new skill or manual without an entry falls back to its source name and still appears.

Learn arranges the published guides as courses. Reading times are calculated from each guide's length at 220 words per minute. A guide that is not placed in a course appears under "More guides".

External web links, including links in source-backed guides, open in a new tab with `noopener noreferrer`. Internal links, downloads, and email links retain their normal behavior.

The footer links to a website privacy policy generated in `scripts/build.mjs`. Review it whenever hosting, analytics, browser-side behavior, or the privacy contact changes.

Learn guides use a 1200px article shell with prose capped at 75ch. Tables and code can use the full inner width; tables use 16px text and keyboard-focusable horizontal scrolling when needed. Mobile guides retain 16px gutters.

Keep build provenance out of the main reading flow: the Shop Log's engineering records hold the framework version and revision, linked as "Source details" from every footer. Artifact revisions and skill file inventories live in collapsed technical details; roles, provisional status, and installation requirements stay visible. Guide headers link to their pinned source without repeating repository paths or revisions. The source-build guide notes its snapshot and links to current downloads. Review Garage in Action's capability and maturity claims against each new source snapshot; its historical issue and release links describe specific past events. The generator corrects stale release wording, including the first published macOS package release (`v0.5.1`), removes Windows-signing discussion from the rendered guide, and corrects the skill guide's collision wording to distinguish blocking collisions from coexistence. Review those edits when updating the snapshot.

## Publish

Run `npm run build`, deploy `dist/` as a static Vercel output, and use the generated `rss.xml`. The repository's `vercel.json` sets the Output Directory to `dist` rather than Vercel's default `public`. No server, database, analytics, or authentication is required.

Homepage links use `/`; Vercel permanently redirects legacy `/index.html` requests to `/`.

