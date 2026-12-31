import { useSyncExternalStore } from 'react';

const QUERY = '(pointer: coarse)';
const subscribe = (onChange: () => void) => {
  const media = window.matchMedia(QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
};

/** Touch screens keep the phone's own pickers, which are easier to use with a thumb */
export const useCoarsePointer = () => useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches);
