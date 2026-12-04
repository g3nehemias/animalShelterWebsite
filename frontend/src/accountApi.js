export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function createAccountApi(base = '/api/v1', fetchRequest = globalThis.fetch) {
  let csrf;
  let csrfRequest;
  let context = 0;
  const sessionListeners = new Set();

  function resetCsrf() {
    csrf = undefined;
    csrfRequest = undefined;
  }

  function invalidateSession() {
    context += 1;
    resetCsrf();
  }

  async function send(path, method = 'GET', body, token) {
    let response;
    try {
      response = await fetchRequest(`${base.replace(/\/$/, '')}${path}`, {
        method,
        credentials: 'include',
        headers: {
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
          ...(token && { 'X-CSRF-Token': token })
        },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
    } catch {
      throw new ApiError('Cannot reach the account service. Check your connection and try again.', 0, 'NETWORK_ERROR');
    }

    const payload = await response.json().catch(() => null);
    if (response.ok && payload?.success === true) return payload.data;

    const code = payload?.error?.code ?? (response.status >= 500 ? 'SERVICE_UNAVAILABLE' : undefined);
    let message = payload?.error?.message;
    if (code === 'VALIDATION_ERROR') message = 'Check the information you entered and try again.';
    if (response.status === 429) message = 'Too many requests. Wait before trying again.';
    if (code === 'SERVICE_UNAVAILABLE') message = 'The account service is unavailable. Try again when it is back online.';
    throw new ApiError(message || 'The account service could not complete the request. Try again.', response.status, code);
  }

  function getCsrf() {
    if (csrf) return csrf;
    if (!csrfRequest) {
      const pending = send('/auth/csrf').then(({ csrfToken }) => {
        if (csrfRequest === pending) csrf = csrfToken;
        return csrfToken;
      }).finally(() => {
        if (csrfRequest === pending) csrfRequest = undefined;
      });
      csrfRequest = pending;
    }
    return csrfRequest;
  }

  async function request(path, { method = 'GET', body, changesSession = false } = {}) {
    const startedIn = context;
    function ensureCurrentContext() {
      if (startedIn !== context) throw new ApiError('Your session changed. Try again.', 409, 'SESSION_CHANGED');
    }
    try {
      let result;
      if (method === 'GET') {
        result = await send(path);
      } else {
        const token = await getCsrf();
        ensureCurrentContext();
        try {
          result = await send(path, method, body, token);
        } catch (error) {
          if (error.code !== 'CSRF_INVALID' || error.status !== 403 || startedIn !== context) throw error;
          if (csrf === token) resetCsrf();
          const fresh = await getCsrf();
          ensureCurrentContext();
          result = await send(path, method, body, fresh);
        }
      }
      if (changesSession) invalidateSession();
      else ensureCurrentContext();
      return result;
    } catch (error) {
      const restoring = method === 'GET' && path === '/me';
      if (error.code === 'AUTHENTICATION_REQUIRED' && startedIn === context && !restoring) {
        invalidateSession();
        for (const listener of sessionListeners) listener();
      }
      throw error;
    }
  }

  const post = (path, body, changesSession) => request(path, { method: 'POST', body, changesSession });
  const patch = (path, body) => request(path, { method: 'PATCH', body });

  return {
    readAnimalData: (path) => request(path),
    submitInquiry: (body) => post('/inquiries', body),
    createMedicalRecord: (animalId, body) => post(`/staff/animals/${animalId}/medical-records`, body),
    updateHealthSummary: (animalId, body) => patch(`/staff/animals/${animalId}/health-summary`, body),
    readVolunteerData: (path) => request(path),
    volunteerAction: (path, body) => post(path, body),
    saveVolunteerOpportunity: (body, id) => id
      ? patch(`/staff/volunteer-opportunities/${id}`, body) : post('/staff/volunteer-opportunities', body),
    submitApplication: (body) => post('/me/applications', body),
    changeApplication: (path, id, action, body) => post(`${path}/${id}/${action}`, body),
    scheduleAdoptionAppointment: (body) => post('/staff/adoption-appointments', body),
    editAdoptionAppointment: (id, body) => patch(`/staff/adoption-appointments/${id}`, body),
    saveAnimal: (body, id) => id ? patch(`/staff/animals/${id}`, body) : post('/staff/animals', body),
    archiveAnimal: (id, reason) => post(`/staff/animals/${id}/archive`, { reason }),
    restoreAnimal: (id) => post(`/staff/animals/${id}/restore`),
    setFavorite: (id, saved) => request(`/me/favorites/${id}`, { method: saved ? 'PUT' : 'DELETE' }),
    invalidateSession,
    subscribeToSessionExpiry(listener) {
      sessionListeners.add(listener);
      return () => sessionListeners.delete(listener);
    },
    me: () => request('/me'),
    updateProfile: (body) => patch('/me', body),
    register: (body) => post('/auth/register', body),
    login: (body) => post('/auth/login', body, true),
    logout: () => post('/auth/logout', undefined, true),
    activity: () => post('/auth/session/activity'),
    requestReset: (email) => post('/auth/password-reset/request', { email }),
    resetPassword: (body) => post('/auth/password-reset/confirm', body, true),
    activate: (body) => post('/auth/activation/confirm', body),
    listInternalUsers: (page) => request(`/staff/users?page=${page}`),
    getInternalUser: (id) => request(`/staff/users/${id}`),
    createInternalUser: (body) => post('/staff/users', body),
    updateInternalUser: (id, body) => patch(`/staff/users/${id}`, body),
    resendActivation: (id) => post(`/staff/users/${id}/activation/resend`)
  };
}

export const accountApi = createAccountApi(import.meta.env?.VITE_API_BASE_URL || undefined);
