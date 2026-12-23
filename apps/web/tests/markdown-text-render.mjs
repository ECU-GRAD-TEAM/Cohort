// Renders assistant answers through MarkdownText the way the chat page does, and checks the
// markup: no Markdown characters left on screen, quotes as quotes, and answer text never read as
// HTML. Run with: node tests/markdown-text-render.mjs
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const server = await createServer({
  root: new URL('..', import.meta.url).pathname,
  configFile: false,
  logLevel: 'silent',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});

let passed = 0;
try {
  const { MarkdownText } = await server.ssrLoadModule('/src/components/common/MarkdownText.jsx');
  const render = (text) => renderToStaticMarkup(createElement(MarkdownText, { text }));
  const check = (name, fn) => {
    try {
      fn();
    } catch (error) {
      error.message = `${name}: ${error.message}`;
      throw error;
    }
    passed += 1;
  };

  check('bold inside italic shows no asterisks', () => {
    const html = render('*"Imagine the core loops run **instantly**"*');
    assert.match(html, /<em>&quot;Imagine the core loops run <strong class="font-bold">instantly<\/strong>&quot;<\/em>/);
    assert.doesNotMatch(html, /\*/);
  });

  check('a block quote is shown as a quote, with its formatting and without the marker', () => {
    const html = render('> *"Imagine the core loops run **instantly**"*\n>\n> - one\n> > deeper');
    assert.match(html, /^<div[^>]*><blockquote[^>]*><p><em>/);
    assert.match(html, /<ul[^>]*><li[^>]*>one<\/li><\/ul><blockquote[^>]*><p>deeper<\/p><\/blockquote><\/blockquote><\/div>$/);
    assert.doesNotMatch(html, /\*|&gt;/);
  });

  check('answer text that looks like HTML is shown as text', () => {
    const html = render('> <img src=x onerror=alert(1)> **<b>hi</b>**');
    assert.doesNotMatch(html, /<img|<b>/);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt; <strong class="font-bold">&lt;b&gt;hi&lt;\/b&gt;<\/strong>/);
  });
} finally {
  await server.close();
}

console.log(`markdown render: ${passed} checks passed`);
