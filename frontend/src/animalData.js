import { useEffect, useMemo, useState } from 'react';
import { accountApi } from './accountApi.js';

export function useAnimalData(path, read = accountApi.readAnimalData) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    read(path, () => cancelled).then((data) => {
      if (!cancelled) setResult({ path, revision, data });
    }).catch((error) => {
      if (!cancelled) setResult({ path, revision, error: error.message });
    });
    return () => { cancelled = true; };
  }, [path, read, revision]);
  const current = result?.path === path ? result : undefined;
  return { data: current?.data, error: current?.revision === revision ? current?.error : undefined,
    loading: Boolean(path && current?.revision !== revision), reload: () => setRevision((value) => value + 1) };
}

export function animalQuery(path, filters) {
  const params = new URLSearchParams(Object.entries(filters)
    .map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value])
    .filter(([, value]) => value !== '' && value != null));
  return `${path}?${params}`;
}

export async function readAllPages(path, cancelled, read = accountApi.readAnimalData) {
  const getPage = (page) => read(`${path}${path.includes('?') ? '&' : '?'}limit=100&page=${page}`);
  const firstPage = await getPage(1);
  const items = [...firstPage.items];
  const lastPage = Math.ceil(firstPage.total / firstPage.limit);
  for (let page = 2; page <= lastPage && !cancelled(); page += 1) {
    const next = await getPage(page);
    items.push(...next.items);
  }
  return items;
}

export function useAnimalReferences(enabled = true) {
  const { data: animals, loading, error, reload } = useAnimalData(enabled ? '/staff/animals' : null, readAllPages);
  const references = useMemo(() => ({
    byId: new Map(animals?.map((animal) => [animal.id, animal])),
    active: animals?.filter((animal) => !animal.archivedAt) ?? []
  }), [animals]);

  function animalName(id) {
    return references.byId.get(Number(id))?.name ?? (loading ? 'Loading animal…' : error ? 'Animal name unavailable' : 'Unknown Animal');
  }

  function canSelectAnimal(id) {
    const animal = references.byId.get(Number(id));
    return !loading && !error && Boolean(animal && !animal.archivedAt);
  }

  return { activeAnimals: references.active, animalName, canSelectAnimal, loading, error, reload };
}

export function formatAge(months) {
  const years = Math.floor(months / 12);
  const remainder = months % 12;
  const yearsLabel = `${years} ${years === 1 ? 'year' : 'years'}`;
  const monthsLabel = `${remainder} ${remainder === 1 ? 'month' : 'months'}`;
  return years ? [yearsLabel, remainder && monthsLabel].filter(Boolean).join(', ') : monthsLabel;
}

const optional = ['breed', 'size', 'photoUrl', 'description', 'color', 'location'];

export function animalForm(animal) {
    return {
        name: animal?.name ?? '', species: animal?.species ?? 'Dog', breed: animal?.breed ?? '',
        age: animal?.age ?? '', gender: animal?.gender ?? 'Unknown', size: animal?.size ?? '',
        admissionDate: animal?.admissionDate?.slice(0, 10) ?? '',
        photoUrl: animal?.photoUrl ?? '', description: animal?.description ?? '', color: animal?.color ?? '',
        location: animal?.location ?? '', intakeWeightLb: animal?.intakeWeightLb ?? ''
    };
}

export function animalPayload(form, original) {
    const data = { ...form, age: Number(form.age), intakeWeightLb: form.intakeWeightLb === '' ? null : Number(form.intakeWeightLb) };
    for (const field of optional) data[field] = form[field].trim() || null;
    data.name = form.name.trim();
    data.species = form.species.trim();
    if (!original) return data;
    return Object.fromEntries(Object.entries(data).filter(([key, value]) => {
        const before = key === 'admissionDate' ? original.admissionDate.slice(0, 10)
            : key === 'intakeWeightLb' && original[key] != null ? Number(original[key]) : original[key];
        return before !== value;
    }));
}
