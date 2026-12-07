import { createContext } from 'react';

// Kept apart from InventoryProvider so the provider file only exports a component (React Fast Refresh requirement).
export const InventoryContext = createContext(null);
