import React, { useMemo } from 'react';
import { parseMarkdown } from '../../lib/markdown';

function Inline({ nodes }) {
  return nodes.map((node, index) => {
    if (node.type === 'strong') {
      return (
        <strong key={index} className="font-bold">
          <Inline nodes={node.children} />
        </strong>
      );
    }
    if (node.type === 'em') {
      return (
        <em key={index}>
          <Inline nodes={node.children} />
        </em>
      );
    }
    if (node.type === 'code') {
      return (
        <code key={index} className="rounded bg-[#EFE7DA] px-1 py-0.5 font-mono text-[0.85em]">
          {node.text}
        </code>
      );
    }
    if (node.type === 'break') return <br key={index} />;
    return <React.Fragment key={index}>{node.text}</React.Fragment>;
  });
}

function List({ list }) {
  const Tag = list.ordered ? 'ol' : 'ul';
  return (
    <Tag
      start={list.ordered && list.start !== 1 ? list.start : undefined}
      className={`${list.ordered ? 'list-decimal' : 'list-disc'} ps-5 space-y-1 marker:text-[#B81104]`}
    >
      {list.items.map((item, index) => (
        <li key={index} className="ps-0.5">
          <Inline nodes={item.children} />
          {item.nested.map((nested, nestedIndex) => (
            <div key={nestedIndex} className="mt-1">
              <List list={nested} />
            </div>
          ))}
        </li>
      ))}
    </Tag>
  );
}

function Blocks({ blocks }) {
  return blocks.map((block, index) => {
    if (block.type === 'heading') {
      return (
        <p key={index} className="pt-1 font-bold text-[#1A1715]">
          <Inline nodes={block.children} />
        </p>
      );
    }
    if (block.type === 'list') return <List key={index} list={block} />;
    if (block.type === 'rule') return <hr key={index} className="border-[#E5DCCF]" />;
    if (block.type === 'quote') {
      return (
        <blockquote key={index} className="space-y-2 border-s-2 border-[#B81104]/40 ps-3 text-[#514740]">
          <Blocks blocks={block.children} />
        </blockquote>
      );
    }
    return (
      <p key={index}>
        <Inline nodes={block.children} />
      </p>
    );
  });
}

/**
 * Assistant text with its Markdown shown as formatting. Built from React elements, never HTML.
 * The whole answer takes one direction from its opening words, so an Arabic answer that lists
 * English course names still reads right to left.
 */
export function MarkdownText({ text, className = '' }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <div className={`space-y-2 ${className}`} dir="auto">
      <Blocks blocks={blocks} />
    </div>
  );
}
