'use client';

import { getToken } from './token';

const GRAPH = 'https://graph.microsoft.com/v1.0';

export class GraphError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  if (!token) throw new GraphError(401, 'Ingen token. Klistra in en token under Inställningar.');
  const res = await fetch(url.startsWith('http') ? url : GRAPH + url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const j = await res.json();
      if (j?.error?.message) msg = `${res.status}: ${j.error.message}`;
    } catch {
      /* ignore */
    }
    if (res.status === 401) msg = 'Token har gått ut eller saknar behörighet (401).';
    throw new GraphError(res.status, msg);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export interface SpColumn {
  name: string;
  displayName: string;
  readOnly?: boolean;
  hidden?: boolean;
  boolean?: object;
  number?: object;
  dateTime?: object;
  choice?: { choices?: string[] };
  personOrGroup?: object;
  lookup?: object;
  calculated?: object;
}

export interface SpList {
  id: string;
  displayName: string;
  name: string;
}

export interface SpItem {
  id: string;
  createdDateTime: string;
  lastModifiedDateTime: string;
  fields: Record<string, unknown>;
}

export async function getSite(hostname: string, sitePath: string) {
  const path = sitePath.startsWith('/') ? sitePath : '/' + sitePath;
  return call<{ id: string; displayName: string; webUrl: string }>(path === '/' ? `/sites/${hostname}` : `/sites/${hostname}:${path}`);
}

export async function getLists(siteId: string) {
  const r = await call<{ value: SpList[] }>(`/sites/${siteId}/lists?$select=id,displayName,name&$top=200`);
  return r.value;
}

export async function getColumns(siteId: string, listId: string) {
  const r = await call<{ value: SpColumn[] }>(
    `/sites/${siteId}/lists/${listId}/columns`,
  );
  return r.value;
}

export async function getAllItems(siteId: string, listId: string) {
  const out: SpItem[] = [];
  let next: string | undefined = `/sites/${siteId}/lists/${listId}/items?$expand=fields&$top=999`;
  while (next) {
    const page: { value: SpItem[]; '@odata.nextLink'?: string } = await call(next);
    out.push(...page.value);
    next = page['@odata.nextLink'];
  }
  return out;
}

export async function createItem(siteId: string, listId: string, fields: Record<string, unknown>) {
  return call<SpItem>(`/sites/${siteId}/lists/${listId}/items`, {
    method: 'POST',
    body: JSON.stringify({ fields }),
  });
}

export async function updateItem(siteId: string, listId: string, itemId: string, fields: Record<string, unknown>) {
  return call<Record<string, unknown>>(`/sites/${siteId}/lists/${listId}/items/${itemId}/fields`, {
    method: 'PATCH',
    body: JSON.stringify(fields),
  });
}

export async function deleteItem(siteId: string, listId: string, itemId: string) {
  return call<void>(`/sites/${siteId}/lists/${listId}/items/${itemId}`, { method: 'DELETE' });
}

export async function createList(siteId: string, body: Record<string, unknown>) {
  return call<SpList>(`/sites/${siteId}/lists`, { method: 'POST', body: JSON.stringify(body) });
}

/** Sends an e-mail as the signed-in user (needs Mail.Send in the token). */
export async function sendMail(to: string, subject: string, body: string) {
  return call<void>('/me/sendMail', {
    method: 'POST',
    body: JSON.stringify({
      message: { subject, body: { contentType: 'Text', content: body }, toRecipients: [{ emailAddress: { address: to } }] },
      saveToSentItems: true,
    }),
  });
}

export async function me() {
  return call<{ displayName: string; mail: string; userPrincipalName: string }>('/me?$select=displayName,mail,userPrincipalName');
}

/** Uploads a file into the site's document library ("Delade dokument"), replacing a file with the same name. */
export async function uploadToLibrary(siteId: string, path: string, data: Blob, contentType = 'application/pdf') {
  const enc = path.split('/').map(encodeURIComponent).join('/');
  return call<{ id: string; name: string; webUrl: string }>(`/sites/${siteId}/drive/root:/${enc}:/content?@microsoft.graph.conflictBehavior=replace`, {
    method: 'PUT',
    body: data,
    headers: { 'Content-Type': contentType },
  });
}

/** E-mail with attachments (base64) from the signed-in account. Needs Mail.Send. */
export async function sendMailWithFiles(to: string[], subject: string, body: string, files: { name: string; contentType: string; base64: string }[]) {
  return call<void>('/me/sendMail', {
    method: 'POST',
    body: JSON.stringify({
      message: {
        subject, body: { contentType: 'Text', content: body },
        toRecipients: to.filter(Boolean).map((a) => ({ emailAddress: { address: a } })),
        attachments: files.map((f) => ({ '@odata.type': '#microsoft.graph.fileAttachment', name: f.name, contentType: f.contentType, contentBytes: f.base64 })),
      },
      saveToSentItems: true,
    }),
  });
}
