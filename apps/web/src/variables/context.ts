import { describeVariable, type VariableInfo, type VariableScope } from '@pigeonlab/engine/variables';
import { createContext, useContext } from 'react';

/** The variables in effect for the request being edited (FR-ENV-4). */
export interface VariablesView {
  scope: VariableScope;
  /** Names whose values are shown masked, such as secrets. */
  masked?: ReadonlySet<string>;
}

export const VariablesContext = createContext<VariablesView>({ scope: new Map() });

export function useVariables(): VariablesView {
  return useContext(VariablesContext);
}

export function describe(name: string, view: VariablesView): VariableInfo {
  return describeVariable(name, view.scope);
}

export const SCOPE_LABEL: Record<string, string> = {
  global: 'Global',
  environment: 'Environment',
  collection: 'Collection',
  folder: 'Folder',
  request: 'Request',
};
