import { useCallback, useEffect, useState } from 'react';
import type { DataSource, Workspace } from './types';
import { newWorkspace, migrateWorkspace } from './types';
import { demoWorkspace } from './demo';

const KEY = 'xsiam-pipeline-studio.v1';

interface State {
  workspaces: Workspace[];
  activeWorkspaceId: string | null;
}

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as State;
      if (Array.isArray(s.workspaces)) return { ...s, workspaces: s.workspaces.map(migrateWorkspace) };
    }
  } catch { /* ignore */ }
  const demo = demoWorkspace();
  return { workspaces: [demo], activeWorkspaceId: demo.id };
}

export function useStore() {
  const [state, setState] = useState<State>(load);

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(state));
  }, [state]);

  const touch = (w: Workspace): Workspace => ({ ...w, updatedAt: new Date().toISOString() });

  const updateWorkspace = useCallback((id: string, patch: Partial<Workspace>) => {
    setState((s) => ({ ...s, workspaces: s.workspaces.map((w) => (w.id === id ? touch({ ...w, ...patch }) : w)) }));
  }, []);

  const addWorkspace = useCallback((name: string, customer: string) => {
    const w = newWorkspace(name, customer);
    setState((s) => ({ workspaces: [...s.workspaces, w], activeWorkspaceId: w.id }));
    return w.id;
  }, []);

  const importWorkspace = useCallback((raw: Workspace) => {
    const w = migrateWorkspace(raw);
    setState((s) => {
      const exists = s.workspaces.some((x) => x.id === w.id);
      const ws = exists ? s.workspaces.map((x) => (x.id === w.id ? w : x)) : [...s.workspaces, w];
      return { workspaces: ws, activeWorkspaceId: w.id };
    });
  }, []);

  const deleteWorkspace = useCallback((id: string) => {
    setState((s) => {
      const ws = s.workspaces.filter((w) => w.id !== id);
      return { workspaces: ws, activeWorkspaceId: ws[0]?.id ?? null };
    });
  }, []);

  const setActive = useCallback((id: string) => setState((s) => ({ ...s, activeWorkspaceId: id })), []);

  const upsertSource = useCallback((wsId: string, src: DataSource) => {
    setState((s) => ({
      ...s,
      workspaces: s.workspaces.map((w) => {
        if (w.id !== wsId) return w;
        const exists = w.sources.some((x) => x.id === src.id);
        return touch({ ...w, sources: exists ? w.sources.map((x) => (x.id === src.id ? src : x)) : [...w.sources, src] });
      }),
    }));
  }, []);

  const deleteSource = useCallback((wsId: string, srcId: string) => {
    setState((s) => ({
      ...s,
      workspaces: s.workspaces.map((w) => (w.id === wsId ? touch({ ...w, sources: w.sources.filter((x) => x.id !== srcId) }) : w)),
    }));
  }, []);

  const active = state.workspaces.find((w) => w.id === state.activeWorkspaceId) ?? null;

  return { state, active, updateWorkspace, addWorkspace, importWorkspace, deleteWorkspace, setActive, upsertSource, deleteSource };
}

export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
