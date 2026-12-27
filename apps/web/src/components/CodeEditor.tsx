import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { html } from '@codemirror/lang-html';
import { json } from '@codemirror/lang-json';
import { xml } from '@codemirror/lang-xml';
import {
  HighlightStyle,
  bracketMatching,
  foldGutter,
  indentOnInput,
  syntaxHighlighting,
  syntaxTree,
  type LanguageSupport,
} from '@codemirror/language';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, StateEffect, type Extension } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import {
  Decoration,
  EditorView,
  MatchDecorator,
  ViewPlugin,
  hoverTooltip,
  keymap,
  lineNumbers,
  placeholder as placeholderExt,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { createRoot } from 'react-dom/client';
import { describe, type VariablesView } from '../variables/context.js';
import { VariableCard } from './VariableHint.js';
import { tags } from '@lezer/highlight';
import { createElement, useEffect, useRef } from 'react';
import styles from './Editor.module.css';

export type CodeLanguage = 'json' | 'xml' | 'html' | 'text';

const LANGUAGES: Record<CodeLanguage, () => LanguageSupport | []> = {
  json: () => json(),
  xml: () => xml(),
  html: () => html(),
  text: () => [],
};

// Colours come from the theme's CSS variables, so light and dark both work.
const highlight = HighlightStyle.define([
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--color-success)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--color-warning)' },
  { tag: [tags.propertyName, tags.attributeName], color: 'var(--color-accent)' },
  { tag: [tags.tagName, tags.keyword], color: 'var(--color-sheen)' },
  { tag: [tags.comment], color: 'var(--color-text-subtle)', fontStyle: 'italic' },
  { tag: [tags.invalid], color: 'var(--color-danger)' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: 'var(--font-size-md)', backgroundColor: 'transparent' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.5' },
  '.cm-content': { caretColor: 'var(--color-text)' },
  '.cm-gutters': {
    backgroundColor: 'var(--color-surface-sunken)',
    color: 'var(--color-text-subtle)',
    border: 'none',
  },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--color-accent-subtle) !important',
  },
  '.cm-placeholder': { color: 'var(--color-text-subtle)' },
  '.cm-variable': { borderRadius: '3px' },
  '.cm-variable-known': { backgroundColor: 'color-mix(in srgb, var(--color-success) 22%, transparent)' },
  '.cm-variable-missing': {
    backgroundColor: 'color-mix(in srgb, var(--color-danger) 22%, transparent)',
    boxShadow: 'inset 0 -2px 0 var(--color-danger)',
  },
  '.cm-tooltip': { border: 'none', backgroundColor: 'transparent' },
});

/** Asks the variable highlighter to redraw, after the variables in effect change. */
const variablesChanged = StateEffect.define<null>();

/** Highlights `{{variables}}` and shows their value on hover (FR-ENV-3, FR-ENV-4). */
function variableExtensions(lookup: () => VariablesView | undefined): Extension {
  const marks = {
    known: Decoration.mark({ class: 'cm-variable cm-variable-known' }),
    missing: Decoration.mark({ class: 'cm-variable cm-variable-missing' }),
  };
  const matcher = new MatchDecorator({
    regexp: /\{\{\s*([^{}]+?)\s*\}\}/g,
    decoration: (match) => {
      const view = lookup();
      return view && describe(match[1]!, view).kind !== 'missing' ? marks.known : marks.missing;
    },
  });
  const highlighter = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = matcher.createDeco(view);
      }
      update(update: ViewUpdate) {
        const redraw = update.transactions.some((t) => t.effects.some((e) => e.is(variablesChanged)));
        this.decorations = redraw
          ? matcher.createDeco(update.view)
          : matcher.updateDeco(update, this.decorations);
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
  const hover = hoverTooltip((view, pos) => {
    const variables = lookup();
    if (!variables) return null;
    const line = view.state.doc.lineAt(pos);
    for (const match of line.text.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)) {
      const from = line.from + match.index;
      const to = from + match[0].length;
      if (pos < from || pos > to) continue;
      const name = match[1]!;
      return {
        pos: from,
        end: to,
        above: false,
        create: () => {
          const dom = document.createElement('div');
          const root = createRoot(dom);
          root.render(
            createElement(VariableCard, {
              name,
              info: describe(name, variables),
            }),
          );
          return { dom, destroy: () => setTimeout(() => root.unmount()) };
        },
      };
    }
    return null;
  });
  return [highlighter, hover];
}

const VALUE_NODES = new Set(['Object', 'Array', 'String', 'Number', 'True', 'False', 'Null']);
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function keyPart(state: EditorState, key: SyntaxNode): string {
  let name: string;
  try {
    name = JSON.parse(state.sliceDoc(key.from, key.to)) as string;
  } catch {
    name = state.sliceDoc(key.from, key.to);
  }
  return IDENTIFIER.test(name) ? `.${name}` : `[${JSON.stringify(name)}]`;
}

/** The JSONPath of the value at `pos`, such as `$.items[2].name` (FR-RES-4). */
export function jsonPathAt(state: EditorState, pos: number): string | undefined {
  if (state.doc.length === 0) return undefined;
  const parts: string[] = [];
  for (
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1);
    node?.parent;
    node = node.parent
  ) {
    const parent: SyntaxNode = node.parent;
    if (parent.name === 'Property') {
      const key = node.name === 'PropertyName' ? node : parent.getChild('PropertyName');
      if (key && (node.name === 'PropertyName' || VALUE_NODES.has(node.name)))
        parts.unshift(keyPart(state, key));
    } else if (parent.name === 'Array' && VALUE_NODES.has(node.name)) {
      let index = 0;
      for (let child = parent.firstChild; child && child.from < node.from; child = child.nextSibling) {
        if (VALUE_NODES.has(child.name)) index++;
      }
      parts.unshift(`[${index}]`);
    }
  }
  return `$${parts.join('')}`;
}

interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language: CodeLanguage;
  readOnly?: boolean;
  /** Wrap long lines (default). Off for very large text, so only the visible part of a long line is drawn. */
  wrap?: boolean;
  label: string;
  placeholder?: string;
  /** For JSON: called with the path of the value under the cursor. */
  onPath?: (path: string | undefined) => void;
  /** Highlights `{{variables}}` against these, with a card on hover. */
  variables?: VariablesView;
}

/** A CodeMirror 6 editor with syntax highlighting, folding, search and undo (FR-REQ-4). */
export function CodeEditor({
  value,
  onChange,
  language,
  readOnly = false,
  wrap = true,
  label,
  placeholder,
  onPath,
  variables,
}: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const languageSlot = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const onPathRef = useRef(onPath);
  const languageRef = useRef(language);
  const variablesRef = useRef(variables);
  const withVariables = variables !== undefined;
  useEffect(() => {
    variablesRef.current = variables;
    view.current?.dispatch({ effects: variablesChanged.of(null) });
  }, [variables]);
  useEffect(() => {
    onChangeRef.current = onChange;
    onPathRef.current = onPath;
    languageRef.current = language;
  }, [onChange, onPath, language]);

  useEffect(() => {
    if (!host.current) return;
    const extensions: Extension[] = [
      lineNumbers(),
      foldGutter(),
      history(),
      indentOnInput(),
      bracketMatching(),
      highlightSelectionMatches(),
      syntaxHighlighting(highlight),
      keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap, ...searchKeymap]),
      languageSlot.current.of(LANGUAGES[language]()),
      EditorState.readOnly.of(readOnly),
      ...(wrap ? [EditorView.lineWrapping] : []),
      // An explicit tabindex: the editor is the keyboard's way into its scrolling area (axe: scrollable-region-focusable).
      EditorView.contentAttributes.of({ 'aria-label': label, tabindex: '0' }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) onChangeRef.current?.(update.state.doc.toString());
        if (
          (update.selectionSet || update.docChanged) &&
          onPathRef.current &&
          languageRef.current === 'json'
        ) {
          onPathRef.current(jsonPathAt(update.state, update.state.selection.main.head));
        }
      }),
      theme,
      ...(withVariables ? [variableExtensions(() => variablesRef.current)] : []),
      ...(placeholder ? [placeholderExt(placeholder)] : []),
    ];
    view.current = new EditorView({
      parent: host.current,
      state: EditorState.create({ doc: value, extensions }),
    });
    return () => view.current?.destroy();
    // The editor is created once; value and language changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, withVariables, wrap]);

  useEffect(() => {
    view.current?.dispatch({ effects: languageSlot.current.reconfigure(LANGUAGES[language]()) });
  }, [language]);

  useEffect(() => {
    const current = view.current;
    if (current && current.state.doc.toString() !== value) {
      current.dispatch({ changes: { from: 0, to: current.state.doc.length, insert: value } });
    }
  }, [value]);

  return <div className={styles.code} ref={host} />;
}
