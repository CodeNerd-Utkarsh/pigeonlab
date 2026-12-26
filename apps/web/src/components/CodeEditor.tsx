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
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import { EditorView, keymap, lineNumbers, placeholder as placeholderExt } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { useEffect, useRef } from 'react';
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
});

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
  label: string;
  placeholder?: string;
  /** For JSON: called with the path of the value under the cursor. */
  onPath?: (path: string | undefined) => void;
}

/** A CodeMirror 6 editor with syntax highlighting, folding, search and undo (FR-REQ-4). */
export function CodeEditor({
  value,
  onChange,
  language,
  readOnly = false,
  label,
  placeholder,
  onPath,
}: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const languageSlot = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const onPathRef = useRef(onPath);
  const languageRef = useRef(language);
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
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ 'aria-label': label }),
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
      ...(placeholder ? [placeholderExt(placeholder)] : []),
    ];
    view.current = new EditorView({
      parent: host.current,
      state: EditorState.create({ doc: value, extensions }),
    });
    return () => view.current?.destroy();
    // The editor is created once; value and language changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly]);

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
