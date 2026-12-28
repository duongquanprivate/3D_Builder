import { useSyncExternalStore } from 'react'
import { kitsVersion, onKitsChange } from './kits'
/** Re-renders a component when extensions add or remove kits. */
export const useKitsVersion = () => useSyncExternalStore(onKitsChange, kitsVersion)
