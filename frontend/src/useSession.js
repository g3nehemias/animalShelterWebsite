import { useEffect, useState } from 'react';
import { accountApi } from './accountApi.js';

function watchSessionActivity(target, recordActivity) {
  const events = ['pointerdown', 'keydown', 'wheel'];
  const controller = new AbortController();
  let timer;
  let lastSent = -Infinity;
  let sending = false;

  function onInteraction(event) {
    if (!event.isTrusted || timer || sending || Date.now() - lastSent < 60_000) return;
    timer = setTimeout(async () => {
      timer = undefined;
      lastSent = Date.now();
      sending = true;
      try {
        await recordActivity();
      } finally {
        sending = false;
      }
    }, 750);
  }

  for (const event of events) target.addEventListener(event, onInteraction, { signal: controller.signal, passive: true });
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}

export function useSession() {
  const [user, setUser] = useState(null);
  const [restoring, setRestoring] = useState(true);
  const [restoreError, setRestoreError] = useState('');
  const [sessionMessage, setSessionMessage] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => accountApi.subscribeToSessionExpiry(() => {
    setUser(null);
    setSessionMessage('Your session ended. Sign in to continue.');
  }), []);

  useEffect(() => {
    let cancelled = false;
    async function restore() {
      try {
        const { user } = await accountApi.me();
        if (!cancelled) setUser(user);
      } catch (error) {
        if (!cancelled && error.code !== 'AUTHENTICATION_REQUIRED') setRestoreError(error.message);
      } finally {
        if (!cancelled) setRestoring(false);
      }
    }
    restore();
    return () => { cancelled = true; };
  }, [attempt]);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    return watchSessionActivity(window, async () => {
      try {
        await accountApi.activity();
      } catch {
        // Session expiry is handled by the client. Transient errors can retry on later interaction.
      }
    });
  }, [userId]);

  function retryRestore() {
    setRestoring(true);
    setRestoreError('');
    setAttempt((previous) => previous + 1);
  }

  function updateUser(nextUser) {
    setUser(nextUser);
    setRestoreError('');
  }

  return { user, updateUser, restoring, restoreError, retryRestore, sessionMessage, setSessionMessage };
}
