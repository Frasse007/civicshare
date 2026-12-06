import { createContext } from 'react';

// Kept apart from AuthProvider so the provider file only exports a component (React Fast Refresh requirement).
export const AuthContext = createContext(null);
