const BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api').replace(/\/$/, '');

export async function request(path, { headers, ...options } = {}) {
  const token = sessionStorage.getItem('unshell_token');
  const res = await fetch(BASE + path, {
    ...options,
    headers: {
      ...(typeof options.body === 'string' && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: 'Bearer ' + token }),
      ...headers,
    },
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && token && token === sessionStorage.getItem('unshell_token')) {
      window.dispatchEvent(new Event('unshell-expired'));
    }
    throw new Error(data?.error || (res.status === 404 ? 'Case unavailable.' : 'Request failed (HTTP ' + res.status + ').'));
  }
  return data;
}

export function normalizeCrn(value) {
  const crn = value.replace(/[\s-]/g, '').toUpperCase();
  return /^\d{1,7}$/.test(crn) ? crn.padStart(8, '0') : crn;
}

export function investigate(input, progressId, parentId) {
  const file = input instanceof File;
  const body = file ? new FormData() : JSON.stringify({ crn: normalizeCrn(input) });
  if (file) body.append('file', input);
  const path = parentId ? '/approve/' + parentId : file ? '/investigate/document' : '/investigate';
  return request(path, { method: 'POST', body, headers: { 'X-Progress-Id': progressId } });
}

export const fetchHistory = (limit = 20) => request('/history?limit=' + limit);
export const fetchInvestigationById = id => request('/history/' + id);
export const deleteInvestigationApi = id => request('/history/' + id, { method: 'DELETE' });
export const addWatch = crn => request('/workspace/watch', { method: 'POST', body: JSON.stringify({ crn }) });
