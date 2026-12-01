'use client';
import { createContext, useContext, useEffect } from 'react';

/** Lets a page opt in to the persistent shell's header search box. */
export interface ShellCtx {
  search: string;
  setSearch: (q: string) => void;
  setSearchEnabled: (on: boolean) => void;
}
export const OwnerShellCtx = createContext<ShellCtx>({ search: '', setSearch: () => {}, setSearchEnabled: () => {} });

export function useShellSearch(): [string, (q: string) => void] {
  const c = useContext(OwnerShellCtx);
  const { setSearchEnabled, setSearch } = c;
  useEffect(() => {
    setSearchEnabled(true);
    return () => { setSearchEnabled(false); setSearch(''); };
  }, [setSearchEnabled, setSearch]);
  return [c.search, c.setSearch];
}
