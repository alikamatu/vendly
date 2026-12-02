import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

import { VerndlyAiSheet } from '@/components/verndly-ai-sheet';

interface VerndlyAiContextValue {
  open: (initialPrompt?: string) => void;
  close: () => void;
}

const VerndlyAiContext = createContext<VerndlyAiContextValue>({
  open: () => {},
  close: () => {},
});

export function VerndlyAiProvider({ children }: { children: React.ReactNode }) {
  const [visible, setVisible] = useState(false);
  const [initialPrompt, setInitialPrompt] = useState<string | null>(null);

  const open = useCallback((prompt?: string) => {
    setInitialPrompt(prompt?.trim() ? prompt.trim() : null);
    setVisible(true);
  }, []);

  const close = useCallback(() => {
    setVisible(false);
  }, []);

  const value = useMemo(() => ({ open, close }), [open, close]);

  return (
    <VerndlyAiContext.Provider value={value}>
      {children}
      <VerndlyAiSheet visible={visible} initialPrompt={initialPrompt} onClose={close} />
    </VerndlyAiContext.Provider>
  );
}

export function useVerndlyAi() {
  return useContext(VerndlyAiContext);
}
