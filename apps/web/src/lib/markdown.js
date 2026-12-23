// Reads the small Markdown subset the assistant writes (paragraphs, headings, lists, quotes,
// rules, bold, italic and code) into plain data. Pages render that data as React elements, so
// an answer is never inserted as HTML.

const ITEM = /^( *)([*+-]|\d{1,9}[.)])[ \t]+(.*)$/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const INDENTED = /^ {2,}\S/;
// "> ", ">>" or a lone ">" starts a quote line; ">=" and ">5" are ordinary text.
const QUOTE = /^ {0,3}>(?=[ \t>]|$)/;
// Quotes nest at most this deep; past it the markers stay as text instead of recursing.
const MAX_QUOTE_DEPTH = 8;

const CODE = /^`([^`\n]+)`/;
const SPECIAL = /[`*_]/;
const SPACE = /\s/u;
const WORD = /[\p{L}\p{N}]/u;

const expandTabs = (line) => line.replace(/^\t+/, (tabs) => '    '.repeat(tabs.length));

const isItem = (line) => ITEM.test(line) && !RULE.test(line);

const stripQuote = (line) => line.replace(/^ {0,3}>[ \t]?/, '');

/** A list item's text without quote markers: a quote inside an item reads as a plain line. */
const unquote = (text) => {
  let rest = text.trim();
  while (QUOTE.test(rest)) rest = stripQuote(rest).trim();
  return rest;
};

/**
 * Splits a line into text, code spans and runs of * or _. A run can open emphasis when the next
 * character is not a space, and close it when the previous one is not. Runs of _ also stay
 * literal inside a word, so snake_case_name is left alone.
 */
function tokenize(source) {
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const char = source[i];
    if (char === '`') {
      const code = CODE.exec(source.slice(i));
      if (code) {
        tokens.push({ type: 'code', text: code[1] });
        i += code[0].length;
        continue;
      }
      tokens.push({ type: 'text', text: char });
      i += 1;
    } else if (char === '*' || char === '_') {
      let end = i;
      while (source[end] === char) end += 1;
      const before = source[i - 1] ?? ' ';
      const after = source[end] ?? ' ';
      let canOpen = !SPACE.test(after);
      let canClose = !SPACE.test(before);
      if (char === '_') {
        canOpen &&= !WORD.test(before);
        canClose &&= !WORD.test(after);
      }
      tokens.push({ type: 'run', char, length: end - i, left: end - i, canOpen, canClose });
      i = end;
    } else {
      const next = source.slice(i + 1).search(SPECIAL);
      const end = next === -1 ? source.length : i + 1 + next;
      tokens.push({ type: 'text', text: source.slice(i, end) });
      i = end;
    }
  }
  return tokens;
}

/** Finished nodes, with unused * and _ kept as text and neighbouring text joined. */
function finish(tokens) {
  const nodes = [];
  for (const token of tokens) {
    const node = token.type === 'run' ? { type: 'text', text: token.char.repeat(token.left) } : token;
    const last = nodes[nodes.length - 1];
    if (node.type === 'text' && !node.text) continue;
    if (node.type === 'text' && last?.type === 'text') last.text += node.text;
    else nodes.push(node);
  }
  return nodes;
}

/**
 * Bold, italic and code inside one line of text. Each closing run is paired with the nearest
 * opening run of the same character before it, so bold inside italic (and the reverse) nests
 * instead of stopping at the wrong asterisk.
 */
export function parseInline(source) {
  const tokens = tokenize(source);
  let c = 0;
  while (c < tokens.length) {
    const closer = tokens[c];
    if (closer.type !== 'run' || !closer.canClose) {
      c += 1;
      continue;
    }
    let o = c - 1;
    for (; o >= 0; o -= 1) {
      const opener = tokens[o];
      if (opener.type !== 'run' || opener.char !== closer.char || !opener.canOpen) continue;
      // A run that could both open and close does not pair with one whose lengths add up to a
      // multiple of 3, so "*a**b**c*" reads as italic around bold.
      const ambiguous = opener.canClose || closer.canOpen;
      const thirds = (opener.length + closer.length) % 3 === 0 && (opener.length % 3 || closer.length % 3);
      if (!(ambiguous && thirds)) break;
    }
    if (o < 0) {
      c += 1;
      continue;
    }
    const opener = tokens[o];
    const used = opener.left >= 2 && closer.left >= 2 ? 2 : 1;
    opener.left -= used;
    closer.left -= used;
    // Runs left unpaired between the two become text and cannot pair with anything later.
    const node = { type: used === 2 ? 'strong' : 'em', children: finish(tokens.slice(o + 1, c)) };
    tokens.splice(o + 1, c - o - 1, node);
    c = o + 2;
    if (!closer.left) tokens.splice(c, 1);
    if (!opener.left) {
      tokens.splice(o, 1);
      c -= 1;
    }
  }
  return finish(tokens);
}

/** Lines of one paragraph or list item, with the line breaks kept. */
const parseLines = (lines) =>
  lines.flatMap((line, index) => (index ? [{ type: 'break' }, ...parseInline(line)] : parseInline(line)));

const newList = (item) => ({
  type: 'list',
  ordered: item.ordered,
  start: item.ordered ? item.number : 1,
  items: [],
});

/** Reads the list that starts at `start`, adds it to `blocks`, and returns the next line to read. */
function parseList(lines, start, blocks) {
  const raw = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      // A blank line ends the list unless more of the list follows it.
      let next = i + 1;
      while (next < lines.length && !lines[next].trim()) next += 1;
      if (next < lines.length && (isItem(lines[next]) || INDENTED.test(lines[next]))) {
        i = next;
        continue;
      }
      break;
    }
    // A quote that is not indented under the item ends the list, as a heading or rule does.
    if (RULE.test(line) || HEADING.test(line) || (QUOTE.test(line) && !INDENTED.test(line))) break;
    const match = ITEM.exec(line);
    if (match) {
      raw.push({
        indent: match[1].length,
        ordered: /\d/.test(match[2]),
        number: Number.parseInt(match[2], 10),
        lines: [unquote(match[3])],
      });
    } else if (INDENTED.test(line) || lines[i - 1].trim()) {
      const text = unquote(line);
      if (text) raw[raw.length - 1].lines.push(text);
    } else {
      break;
    }
    i += 1;
  }

  // Deeper indentation nests a list inside the item above it.
  const stack = [];
  for (const entry of raw) {
    while (stack.length && entry.indent < stack[stack.length - 1].indent) stack.pop();
    let top = stack[stack.length - 1];
    if (top && entry.indent > top.indent) {
      const list = newList(entry);
      top.list.items[top.list.items.length - 1].nested.push(list);
      stack.push({ indent: entry.indent, list });
    } else if (!top || top.list.ordered !== entry.ordered) {
      const list = newList(entry);
      if (stack.length <= 1) {
        blocks.push(list);
        stack.length = 0;
      } else {
        stack.pop();
        const parent = stack[stack.length - 1].list;
        parent.items[parent.items.length - 1].nested.push(list);
      }
      stack.push({ indent: entry.indent, list });
    }
    top = stack[stack.length - 1];
    top.list.items.push({ children: parseLines(entry.lines), nested: [] });
  }
  return i;
}

/** An answer as blocks: paragraph, heading, list, quote and rule. */
export function parseMarkdown(source) {
  return parseBlocks(source, 0);
}

function parseBlocks(source, depth) {
  const lines = String(source ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(expandTabs);
  const blocks = [];
  let paragraph = null;
  const flush = () => {
    if (paragraph) blocks.push({ type: 'paragraph', children: parseLines(paragraph) });
    paragraph = null;
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      flush();
      i += 1;
    } else if (RULE.test(line)) {
      flush();
      blocks.push({ type: 'rule' });
      i += 1;
    } else if (HEADING.test(line)) {
      flush();
      const [, hashes, title] = HEADING.exec(line);
      blocks.push({ type: 'heading', level: hashes.length, children: parseInline(title) });
      i += 1;
    } else if (QUOTE.test(line) && depth < MAX_QUOTE_DEPTH) {
      flush();
      // Consecutive quote lines form one quote; what they hold is read like an answer of its own.
      const quoted = [];
      while (i < lines.length && QUOTE.test(lines[i])) quoted.push(stripQuote(lines[i++]));
      blocks.push({ type: 'quote', children: parseBlocks(quoted.join('\n'), depth + 1) });
    } else if (isItem(line)) {
      flush();
      i = parseList(lines, i, blocks);
    } else {
      (paragraph ??= []).push(line.trim());
      i += 1;
    }
  }
  flush();
  return blocks;
}
