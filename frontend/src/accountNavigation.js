import { useEffect, useState } from 'react';

export function readRoute(browser) {
  const { pathname, search, hash } = browser.location;
  const path = pathname.slice(1).replace(/\/$/, '');
  const profileId = /^animals\/(\d+)$/.exec(path)?.[1];
  const contactAnimalId = /^animals\/(\d+)\/contact$/.exec(path)?.[1];
  const page = contactAnimalId ? 'contact' : profileId ? 'animal-details' : path;
  let token;
  if (['reset-password', 'activate-account'].includes(page) && hash) {
    token = new URLSearchParams(hash.slice(1)).get('token');
    browser.history.replaceState(browser.history.state, '', pathname + search);
  }
  const linkedAnimalId = contactAnimalId ?? profileId;
  return { page, token, animalId: linkedAnimalId ? Number(linkedAnimalId) : browser.history.state?.animalId };
}

export function useAccountNavigation(initialRoute) {
  const [route, setRoute] = useState(initialRoute);
  useEffect(() => {
    function handlePopState() {
      const next = readRoute(window);
      setRoute((previous) => ({
        ...next,
        confirmationVisit: next.token === undefined ? undefined : (previous.confirmationVisit ?? 0) + 1
      }));
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  function navigate(page, animal) {
    const keepAnimal = page === 'application' || (route.page === 'application' && page === 'animal-details');
    const animalId = animal?.id ?? (keepAnimal ? route.animalId : undefined);
    const path = page === 'contact' && animalId ? `/animals/${animalId}/contact` : page ? `/${page}` : '/';
    if (window.location.pathname !== path || animalId !== route.animalId) {
      window.history.pushState({ animalId }, '', path);
    }
    setRoute({ page, animalId });
  }

  return { route, navigate };
}
