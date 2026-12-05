import { useCallback, useEffect, useState } from 'react';
import {
  createTripList,
  deleteTripList,
  listTripLists,
  renameTripList,
  type TripList,
} from './tripListsApi';

/** Batch 10: the signed-in person's trip lists, newest first. */
export function useTripLists(userId: string | null) {
  const [lists, setLists] = useState<TripList[]>([]);

  useEffect(() => {
    let cancelled = false;
    if (!userId) {
      setLists([]);
      return;
    }
    listTripLists()
      .then((data) => { if (!cancelled) setLists(data); })
      .catch(console.error);
    return () => { cancelled = true; };
  }, [userId]);

  const create = useCallback(async (name: string) => {
    const list = await createTripList(name);
    setLists((prev) => [list, ...prev]);
    return list;
  }, []);

  const rename = useCallback(async (id: string, name: string) => {
    const clean = await renameTripList(id, name);
    setLists((prev) => prev.map((l) => (l.id === id ? { ...l, name: clean } : l)));
  }, []);

  const remove = useCallback(async (id: string) => {
    await deleteTripList(id);
    setLists((prev) => prev.filter((l) => l.id !== id));
  }, []);

  return { lists, create, rename, remove };
}
