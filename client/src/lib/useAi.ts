import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import type { AiStatus } from './types';

/** Whether this account can use the AI helpers, and how many answers are left today; null until known */
export function useAi(wanted = true) {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const refresh = useCallback(() => {
    api
      .aiStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);
  useEffect(() => {
    if (wanted) refresh();
  }, [wanted, refresh]);
  return { status, refresh };
}
