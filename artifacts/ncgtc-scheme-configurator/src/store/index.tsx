import { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';
import { Scheme } from './schema';
import { initialSchemes } from './seed';

interface State {
  schemes: Scheme[];
  addScheme: (scheme: Scheme) => void;
  updateScheme: (id: string, scheme: Scheme) => void;
  deleteScheme: (id: string) => void;
}

const StoreContext = createContext<State | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [schemes, setSchemes] = useState<Scheme[]>(() => {
    try {
      const saved = localStorage.getItem('ncgtc-schemes');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {
      console.error("Failed to parse schemes from local storage", e);
    }
    return initialSchemes;
  });

  useEffect(() => {
    localStorage.setItem('ncgtc-schemes', JSON.stringify(schemes));
  }, [schemes]);

  const addScheme = useCallback((scheme: Scheme) => {
    setSchemes(prev => [...prev, scheme]);
  }, []);

  const updateScheme = useCallback((id: string, scheme: Scheme) => {
    setSchemes(prev => prev.map(s => s.id === id ? scheme : s));
  }, []);

  const deleteScheme = useCallback((id: string) => {
    setSchemes(prev => prev.filter(s => s.id !== id));
  }, []);

  return (
    <StoreContext.Provider value={{ schemes, addScheme, updateScheme, deleteScheme }}>
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const context = useContext(StoreContext);
  if (!context) throw new Error('useStore must be used within StoreProvider');
  return context;
}
