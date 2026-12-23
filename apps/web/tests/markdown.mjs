// Checks how assistant answers are read as formatted text. Run with: node tests/markdown.mjs
import assert from 'node:assert/strict';
import { parseInline, parseMarkdown } from '../src/lib/markdown.js';

let passed = 0;
const check = (name, fn) => {
  try {
    fn();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
  passed += 1;
};

const text = (value) => ({ type: 'text', text: value });
const strong = (...children) => ({ type: 'strong', children });
const em = (...children) => ({ type: 'em', children });
const br = { type: 'break' };

check('empty answers have no blocks', () => {
  assert.deepEqual(parseMarkdown(''), []);
  assert.deepEqual(parseMarkdown(undefined), []);
  assert.deepEqual(parseMarkdown('  \n\n '), []);
});

check('paragraphs are split by blank lines and keep their line breaks', () => {
  assert.deepEqual(parseMarkdown('Hello there.\nSecond line.\n\nNext paragraph.'), [
    { type: 'paragraph', children: [text('Hello there.'), br, text('Second line.')] },
    { type: 'paragraph', children: [text('Next paragraph.')] },
  ]);
});

check('bold, italic and code are read inside a line', () => {
  assert.deepEqual(parseMarkdown('**Cumulative GPA:** **3.5** and *(Level 1)* with `SET 113`'), [
    {
      type: 'paragraph',
      children: [
        strong(text('Cumulative GPA:')),
        text(' '),
        strong(text('3.5')),
        text(' and '),
        em(text('(Level 1)')),
        text(' with '),
        { type: 'code', text: 'SET 113' },
      ],
    },
  ]);
});

check('lone asterisks and underscores stay as written', () => {
  assert.deepEqual(parseMarkdown('5 * 3 = 15 * 1 and snake_case_name'), [
    { type: 'paragraph', children: [text('5 * 3 = 15 * 1 and snake_case_name')] },
  ]);
  assert.deepEqual(parseMarkdown('**unfinished bold'), [
    { type: 'paragraph', children: [text('**unfinished bold')] },
  ]);
});

check('markup-looking text stays text', () => {
  assert.deepEqual(parseMarkdown('<script>alert(1)</script>'), [
    { type: 'paragraph', children: [text('<script>alert(1)</script>')] },
  ]);
});

check('headings and rules', () => {
  assert.deepEqual(parseMarkdown('### Completed Required Courses (6)\n\n---\n\n# Big'), [
    { type: 'heading', level: 3, children: [text('Completed Required Courses (6)')] },
    { type: 'rule' },
    { type: 'heading', level: 1, children: [text('Big')] },
  ]);
});

check('a bullet list with nested bullets and a blank line stays one list', () => {
  const answer = [
    '*   **Fall 2025/2026 Term:**',
    '    *   **Term GPA:** 3.67',
    '    *   **Term Credits Attempted:** 9.0',
    '*   **Spring 2025/2026 Term:**',
    '    *   **Term GPA:** 3.33',
    '',
    '*   **Cumulative GPA:** **3.5** (18.0 credits).',
    '',
    "You've done a fantastic job!",
  ].join('\n');
  assert.deepEqual(parseMarkdown(answer), [
    {
      type: 'list',
      ordered: false,
      start: 1,
      items: [
        {
          children: [strong(text('Fall 2025/2026 Term:'))],
          nested: [
            {
              type: 'list',
              ordered: false,
              start: 1,
              items: [
                { children: [strong(text('Term GPA:')), text(' 3.67')], nested: [] },
                { children: [strong(text('Term Credits Attempted:')), text(' 9.0')], nested: [] },
              ],
            },
          ],
        },
        {
          children: [strong(text('Spring 2025/2026 Term:'))],
          nested: [
            {
              type: 'list',
              ordered: false,
              start: 1,
              items: [{ children: [strong(text('Term GPA:')), text(' 3.33')], nested: [] }],
            },
          ],
        },
        { children: [strong(text('Cumulative GPA:')), text(' '), strong(text('3.5')), text(' (18.0 credits).')], nested: [] },
      ],
    },
    { type: 'paragraph', children: [text("You've done a fantastic job!")] },
  ]);
});

check('a numbered list keeps counting across nested bullets and blank lines', () => {
  const answer = [
    '1. **PHM 022** – Waves',
    '   * **الساعات:** 3.0',
    '',
    '2. **SET 124** – Software Engineering (1)',
    '   * **التقدير:** **A-**',
  ].join('\n');
  const [list, ...rest] = parseMarkdown(answer);
  assert.equal(rest.length, 0);
  assert.equal(list.type, 'list');
  assert.equal(list.ordered, true);
  assert.equal(list.start, 1);
  assert.equal(list.items.length, 2);
  assert.deepEqual(list.items[1].children, [strong(text('SET 124')), text(' – Software Engineering (1)')]);
  assert.deepEqual(list.items[1].nested[0].items[0].children, [strong(text('التقدير:')), text(' '), strong(text('A-'))]);
});

check('a numbered list that starts later keeps its first number', () => {
  const [list] = parseMarkdown('3. Third\n4. Fourth');
  assert.equal(list.start, 3);
  assert.equal(list.items.length, 2);
});

check('a line right after an item continues that item', () => {
  const [list] = parseMarkdown('- First item\n  still the first item\n- Second');
  assert.deepEqual(list.items[0].children, [text('First item'), br, text('still the first item')]);
  assert.equal(list.items.length, 2);
});

check('switching between bullets and numbers at the top starts a new list', () => {
  const blocks = parseMarkdown('- a\n- b\n1. one');
  assert.deepEqual(
    blocks.map((block) => [block.type, block.ordered, block.items.length]),
    [
      ['list', false, 2],
      ['list', true, 1],
    ]
  );
});

check('bold inside italic leaves no stray asterisks', () => {
  assert.deepEqual(parseInline('*"Imagine the core loops run **instantly**"*'), [
    em(text('"Imagine the core loops run '), strong(text('instantly')), text('"')),
  ]);
  assert.deepEqual(parseInline('*run **instantly***'), [em(text('run '), strong(text('instantly')))]);
  assert.deepEqual(parseInline('***Note:** read first*'), [em(strong(text('Note:')), text(' read first'))]);
  assert.deepEqual(parseInline('_see **this** here_'), [em(text('see '), strong(text('this')), text(' here'))]);
  assert.deepEqual(parseInline('*in**side**word*'), [em(text('in'), strong(text('side')), text('word'))]);
});

check('italic inside bold leaves no stray asterisks', () => {
  assert.deepEqual(parseInline('**run *instantly* now**'), [strong(text('run '), em(text('instantly')), text(' now'))]);
  assert.deepEqual(parseInline('**run *instantly***'), [strong(text('run '), em(text('instantly')))]);
  assert.deepEqual(parseInline('***both***'), [em(strong(text('both')))]);
  assert.deepEqual(parseInline('__see *this* here__'), [strong(text('see '), em(text('this')), text(' here'))]);
});

check('emphasis keeps working next to punctuation and code', () => {
  assert.deepEqual(parseInline('**Note:**text'), [strong(text('Note:')), text('text')]);
  assert.deepEqual(parseInline('*see `a*b` here*'), [em(text('see '), { type: 'code', text: 'a*b' }, text(' here'))]);
  assert.deepEqual(parseInline('**a** *b* **c**'), [strong(text('a')), text(' '), em(text('b')), text(' '), strong(text('c'))]);
  assert.deepEqual(parseInline('__init__ and snake_case_name'), [strong(text('init')), text(' and snake_case_name')]);
});

check('a block quote is read as a quote with its own formatting', () => {
  assert.deepEqual(parseMarkdown('Intro.\n> *"Imagine the core loops run **instantly**"*\n> — Notes\n\nAfter.'), [
    { type: 'paragraph', children: [text('Intro.')] },
    {
      type: 'quote',
      children: [
        {
          type: 'paragraph',
          children: [
            em(text('"Imagine the core loops run '), strong(text('instantly')), text('"')),
            br,
            text('— Notes'),
          ],
        },
      ],
    },
    { type: 'paragraph', children: [text('After.')] },
  ]);
});

check('a block quote can hold headings, lists, blank lines and another quote', () => {
  const answer = ['> ### Amdahl', '>', '> - S = 1 / ((1 − P) + P / N)', '> > N → ∞', '>no space'].join('\n');
  assert.deepEqual(parseMarkdown(answer), [
    {
      type: 'quote',
      children: [
        { type: 'heading', level: 3, children: [text('Amdahl')] },
        { type: 'list', ordered: false, start: 1, items: [{ children: [text('S = 1 / ((1 − P) + P / N)')], nested: [] }] },
        { type: 'quote', children: [{ type: 'paragraph', children: [text('N → ∞')] }] },
      ],
    },
    { type: 'paragraph', children: [text('>no space')] },
  ]);
});

check('a quote marker inside a list item is dropped, and a quote after a list ends it', () => {
  const blocks = parseMarkdown('1. **Speed-up**\n   > S = 1 / (1 − P)\n> Outside');
  assert.deepEqual(
    blocks.map((block) => block.type),
    ['list', 'quote']
  );
  assert.deepEqual(blocks[0].items[0].children, [strong(text('Speed-up')), br, text('S = 1 / (1 − P)')]);
  assert.deepEqual(blocks[1].children, [{ type: 'paragraph', children: [text('Outside')] }]);
});

check('">>" nests a quote, and very deep nesting stops instead of recursing forever', () => {
  const paragraph = (value) => ({ type: 'paragraph', children: [text(value)] });
  const quote = (...children) => ({ type: 'quote', children });
  assert.deepEqual(parseMarkdown('>> deep'), [quote(quote(paragraph('deep')))]);
  let depth = 0;
  for (let [block] = parseMarkdown(`${'> '.repeat(5000)}end`); block.type === 'quote'; [block] = block.children) depth += 1;
  assert.ok(depth > 1 && depth < 50, `nested ${depth} quotes deep`);
});

check('a quote marker at the start of a list item is dropped too', () => {
  const [list] = parseMarkdown('- > quoted item');
  assert.deepEqual(list.items[0].children, [text('quoted item')]);
});

check('greater-than signs that are not quote markers stay as written', () => {
  assert.deepEqual(parseMarkdown('>= 2.0 is required\nGPA > 3.0'), [
    { type: 'paragraph', children: [text('>= 2.0 is required'), br, text('GPA > 3.0')] },
  ]);
});

check('Windows line endings and tabs are read like the rest', () => {
  const [list] = parseMarkdown('* top\r\n\t* nested\r\n');
  assert.equal(list.items.length, 1);
  assert.deepEqual(list.items[0].nested[0].items[0].children, [text('nested')]);
});

console.log(`markdown: ${passed} checks passed`);
