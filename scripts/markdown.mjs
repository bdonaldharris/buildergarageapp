import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { Marked, Renderer } from 'marked';

const escape = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function renderMarkdown(markdown, { source, repo, sha, path }) {
  function sourceURL(href, image = false) {
    if (href.startsWith('#')) return href;
    const url = new URL(href, `https://source.invalid/${path}`);
    if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) {
      throw new Error(`Unsupported URL in ${path}: ${href}`);
    }
    if (url.origin !== 'https://source.invalid') return url.href;
    const target = resolve(source, '.' + decodeURIComponent(url.pathname));
    if (!existsSync(target)) throw new Error(`Missing source link in ${path}: ${href}`);
    const kind = image ? 'raw' : statSync(target).isDirectory() ? 'tree' : 'blob';
    return `${repo}/${kind}/${sha}${url.pathname}${url.search}${url.hash}`;
  }

  const renderer = new Renderer();
  const headings = new Map();
  renderer.html = () => '';
  const renderTable = renderer.table;
  renderer.table = function (token) {
    return `<div class="table-scroll" role="region" aria-label="Scrollable table" tabindex="0">${renderTable.call(this, token)}</div>\n`;
  };
  renderer.heading = function ({ tokens, depth }) {
    const text = this.parser.parseInline(tokens);
    const base = text.replace(/<[^>]*>/g, '').toLowerCase().replace(/&[^;]+;/g, '').replace(/[^\p{L}\p{N}_ -]/gu, '').replace(/ /g, '-');
    const count = headings.get(base) || 0;
    headings.set(base, count + 1);
    const id = count ? `${base}-${count}` : base;
    return `<h${depth} id="${escape(id)}">${text}</h${depth}>\n`;
  };
  renderer.link = function ({ href, title, tokens }) {
    return `<a href="${escape(sourceURL(href))}"${title ? ` title="${escape(title)}"` : ''}>${this.parser.parseInline(tokens)}</a>`;
  };
  renderer.image = ({ href, title, text }) => `<img src="${escape(sourceURL(href, true))}" alt="${escape(text)}"${title ? ` title="${escape(title)}"` : ''} loading="lazy">`;
  return new Marked({ renderer, gfm: true }).parse(markdown);
}

/**
 * Renders published release notes. They can change without this site changing, so nothing in them can fail
 * the build or run in the page: raw HTML becomes plain text, unsafe links lose their target, and images
 * become links, which keeps visitors from requesting anything from GitHub.
 */
export function renderNotes(markdown, { repo, version, headingShift = 0, idPrefix = '' }) {
  function safeURL(href) {
    if (href.startsWith('#')) return `${repo}/releases/tag/${version}`;
    let url;
    try { url = new URL(href, `${repo}/blob/${version}/`); } catch { return null; }
    return ['https:', 'http:', 'mailto:'].includes(url.protocol) ? url.href : null;
  }
  const link = (href, inner) => {
    const url = safeURL(href);
    return url ? `<a href="${escape(url)}">${inner}</a>` : inner;
  };
  const ids = new Map();
  const renderer = new Renderer();
  const renderTable = renderer.table;
  renderer.html = ({ text }) => escape(text.replace(/<!--[\s\S]*?-->/g, '').replace(/<\/?[a-z][^>]*>/gi, ''));
  renderer.table = function (token) {
    return `<div class="table-scroll" role="region" aria-label="Scrollable table" tabindex="0">${renderTable.call(this, token)}</div>\n`;
  };
  renderer.heading = function ({ tokens, depth }) {
    const inner = this.parser.parseInline(tokens);
    const level = Math.min(6, depth + headingShift);
    const base = `${idPrefix}${inner.replace(/<[^>]*>/g, '').toLowerCase().replace(/&[^;]+;/g, '').replace(/[^\p{L}\p{N}_ -]/gu, '').replace(/ /g, '-')}`;
    const count = ids.get(base) || 0;
    ids.set(base, count + 1);
    return `<h${level} id="${escape(count ? `${base}-${count}` : base)}">${inner}</h${level}>\n`;
  };
  renderer.link = function ({ href, tokens }) { return link(href, this.parser.parseInline(tokens)); };
  renderer.image = ({ href, text }) => link(href, escape(text || 'Image'));
  return new Marked({ renderer, gfm: true }).parse(markdown);
}
