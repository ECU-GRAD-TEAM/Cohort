// Reads the small Markdown subset the assistant writes (paragraphs, headings, lists, rules,
// bold, italic and code) into plain data. Pages render that data as React elements, so an
// answer is never inserted as HTML.

const ITEM = /^( *)([*+-]|\d{1,9}[.)])[ \t]+(.*)$/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const INDENTED = /^ {2,}\S/;

// Earliest match wins; at the same position code beats bold, and bold beats italic.
const INLINE =
  /`([^`\n]+)`|\*\*(?=\S)(.+?)(?<=\S)\*\*|__(?=\S)(.+?)(?<=\S)__(?!\w)|\*(?=[^\s*])(.+?)(?<=[^\s*])\*|(?<!\w)_(?=[^\s_])(.+?)(?<=[^\s_])_(?!\w)/;

const expandTabs = (line) => line.replace(/^\t+/, (tabs) => '    '.repeat(tabs.length));

const isItem = (line) => ITEM.test(line) && !RULE.test(line);

/** Bold, italic and code inside one line of text. */
export function parseInline(source) {
  const nodes = [];
  let rest = source;
  while (rest) {
    const match = INLINE.exec(rest);
    if (!match) {
      nodes.push({ type: 'text', text: rest });
      break;
    }
    if (match.index > 0) nodes.push({ type: 'text', text: rest.slice(0, match.index) });
    const [, code, strongStars, strongLines, emStar, emLine] = match;
    if (code !== undefined) nodes.push({ type: 'code', text: code });
    else if (strongStars !== undefined || strongLines !== undefined) {
      nodes.push({ type: 'strong', children: parseInline(strongStars ?? strongLines) });
    } else nodes.push({ type: 'em', children: parseInline(emStar ?? emLine) });
    rest = rest.slice(match.index + match[0].length);
  }
  return nodes;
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
    if (RULE.test(line) || HEADING.test(line)) break;
    const match = ITEM.exec(line);
    if (match) {
      raw.push({
        indent: match[1].length,
        ordered: /\d/.test(match[2]),
        number: Number.parseInt(match[2], 10),
        lines: [match[3].trim()],
      });
    } else if (INDENTED.test(line) || lines[i - 1].trim()) {
      raw[raw.length - 1].lines.push(line.trim());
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

/** An answer as blocks: paragraph, heading, list and rule. */
export function parseMarkdown(source) {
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
