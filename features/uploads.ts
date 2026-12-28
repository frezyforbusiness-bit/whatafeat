'use client';
import { assertUpload, PART_BYTES, type UploadKind } from '@/lib/upload-rules';

export type UploadedFile = { pathname: string; name: string };

class Refused extends Error {}

/** Retries a dropped connection or a server hiccup, never a refusal. */
async function call<T>(url: string, init: RequestInit): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, init);
      const data = (await res.json().catch(() => ({}))) as T & { error?: string };
      if (res.ok) return data;
      const message = data.error ?? 'Upload failed. Try again.';
      if (res.status < 500) throw new Refused(message);
      throw new Error(message);
    } catch (error) {
      if (error instanceof Refused) throw error;
      if (attempt === 4) throw error instanceof TypeError ? new Error('Connection lost. Try again.') : error;
      await new Promise((done) => setTimeout(done, attempt * 1000));
    }
  }
}

async function put(kind: UploadKind, file: File): Promise<UploadedFile> {
  assertUpload(kind, file);
  const { pathname, uploadId } = await call<{ pathname: string; uploadId: string }>('/api/upload', {
    method: 'POST',
    body: JSON.stringify({ kind, name: file.name, type: file.type, size: file.size }),
  });
  const url = `/api/upload?${new URLSearchParams({ kind, pathname, uploadId })}`;
  try {
    const etags: string[] = [];
    for (let start = 0; start < file.size; start += PART_BYTES) {
      const body = file.slice(start, start + PART_BYTES);
      const { etag } = await call<{ etag: string }>(`${url}&part=${etags.length + 1}`, { method: 'PUT', body });
      etags.push(etag);
    }
    await call(url, { method: 'PATCH', body: JSON.stringify({ etags }) });
  } catch (error) {
    void fetch(url, { method: 'DELETE' }).catch(() => {});
    throw error;
  }
  return { pathname, name: file.name };
}

export const uploadDemo = (file: File) => put('demo', file);

export const uploadAvatar = (file: File) => put('artwork', file);

/** One at a time: phones on mobile data do better that way. */
export async function uploadDeliveries(files: File[]) {
  const done: UploadedFile[] = [];
  for (const file of files) done.push(await put('delivery', file));
  return done;
}
