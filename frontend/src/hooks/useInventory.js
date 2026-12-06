import { useContext } from 'react';
import { InventoryContext } from '../context/inventoryContext.js';

export function useInventory() {
  const ctx = useContext(InventoryContext);
  if (!ctx) throw new Error('useInventory must be used inside <InventoryProvider>');
  return ctx;
}
