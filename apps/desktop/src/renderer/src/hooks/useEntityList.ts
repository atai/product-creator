import { useState, useEffect, useCallback, useMemo } from 'react';
import { useOnCatalogRefresh } from '@/catalogRefresh';

/**
 * Generic hook for entity list pages with search and filtering
 * Eliminates duplication between workflows/streams list pages
 */
interface UseEntityListOptions {
  app?: string;
  /** Search kept by the caller (the saved screen state); without it the hook keeps its own */
  query?: string;
}

export function useEntityList<T>(
  apiEndpoint: string,
  searchFields: (item: T) => string[],
  options: UseEntityListOptions = {}
) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [ownQuery, setSearchQuery] = useState('');
  const { app } = options;
  const searchQuery = options.query ?? ownQuery;

  const loadItems = useCallback(async () => {
    try {
      setLoading(true);
      const endpointWithApp = buildEndpoint(apiEndpoint, app);
      const response = await fetch(endpointWithApp);
      if (!response.ok) throw new Error('Failed to fetch items');
      const data = await response.json();
      setItems(data);
    } catch (error) {
      console.error('Error loading items:', error);
    } finally {
      setLoading(false);
    }
  }, [apiEndpoint, app]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  // a catalog write updates the list in place (app.ui.refresh R1)
  useOnCatalogRefresh(loadItems);

  // derived on every change of items, query or the field extractor (no state to keep in sync)
  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return items;
    return items.filter((item) => searchFields(item).some((field) => field.toLowerCase().includes(query)));
  }, [items, searchQuery, searchFields]);

  return {
    items,
    filteredItems,
    loading,
    searchQuery,
    setSearchQuery,
    reload: loadItems,
  };
}

const buildEndpoint = (apiEndpoint: string, app?: string) => {
  if (!app) return apiEndpoint;
  const separator = apiEndpoint.includes('?') ? '&' : '?';
  return `${apiEndpoint}${separator}app=${encodeURIComponent(app)}`;
};
