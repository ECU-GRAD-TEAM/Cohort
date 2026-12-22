// Every React hook a component calls must be imported from 'react'; a missing import only fails
// when the page renders (it crashed the registrar's Enrolments & Overrides page).
// Run with: node tests/react-hooks-imported.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const HOOKS = ['useState', 'useEffect', 'useCallback', 'useMemo', 'useRef', 'useContext', 'useReducer', 'useLayoutEffect', 'useId', 'useTransition', 'useDeferredValue', 'useSyncExternalStore', 'useImperativeHandle'];
const root = new URL('../src', import.meta.url).pathname;
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(jsx?|tsx?)$/.test(name)) files.push(path);
  }
};
walk(root);

const problems = [];
for (const file of files) {
  const source = readFileSync(file, 'utf8');
  const fromReact = source.match(/import\s+(?:React\s*,\s*)?\{([^}]*)\}\s*from\s*['"]react['"]/);
  const imported = new Set((fromReact ? fromReact[1] : '').split(',').map((s) => s.trim().split(/\s+as\s+/).pop()).filter(Boolean));
  for (const hook of HOOKS) {
    // A bare call (not React.useX, not a property, not a definition of the same name).
    const called = new RegExp(`(^|[^.\\w$])${hook}\\s*\\(`).test(source);
    const defined = new RegExp(`(function\\s+${hook}\\b|(const|let|var)\\s+${hook}\\b)`).test(source);
    if (called && !defined && !imported.has(hook)) problems.push(`${relative(root, file)}: ${hook} is used but not imported from 'react'`);
  }
}
assert.deepEqual(problems, [], problems.join('\n'));
console.log(`react hooks: ${files.length} files checked.`);
