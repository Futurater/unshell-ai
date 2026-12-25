import 'dotenv/config';
import axios from 'axios';
import FormData from 'form-data';

const client = axios.create({
  baseURL: process.env.AI_SERVICE_URL || 'http://localhost:8000',
  timeout: 150_000,
  maxRedirects: 0,
});

export async function runInvestigationByAPI(crn, progressId) {
  const { data } = await client.post('/investigate', { crn, mode: 'api' }, {
    headers: { 'X-Progress-Id': progressId },
  });
  return data;
}

async function upload(path, fileBuffer, filename, progressId, previous) {
  const form = new FormData();
  if (previous) form.append('previous', JSON.stringify(previous));
  form.append('file', fileBuffer, { filename, contentType: 'application/pdf' });
  const { data } = await client.post(path, form, {
    headers: { ...form.getHeaders(), 'X-Progress-Id': progressId },
  });
  return data;
}

export function runInvestigationByDocument(fileBuffer, filename, progressId) {
  return upload('/investigate/document', fileBuffer, filename, progressId);
}

export function resumeInvestigation(threadId, fileBuffer, filename, previous, progressId) {
  return upload('/approve/' + encodeURIComponent(threadId), fileBuffer, filename, progressId, previous);
}

export async function progress(id) {
  return (await client.get('/progress/' + encodeURIComponent(id), { timeout: 2500 })).data;
}

export async function isHealthy() {
  return (await client.get('/health', { timeout: 2500 })).data?.status === 'ok';
}
