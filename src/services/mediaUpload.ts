import { auth } from '../firebase';

export interface UploadResult {
  url: string;
  mediaType: 'image' | 'video';
  size: number;
  mimeType: string;
}

export interface GofileUploadResult {
  downloadPage: string;
  fileName: string;
  size: number;
  id: string;
}

const CHUNK_SIZE = 3 * 1024 * 1024; // 3 MB chunks safely stay below Cloud Run limits

function parseServerResponse<T>(rawText: string, status: number): T {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error(`Upload failed (server status ${status}). Please try again.`);
  }
  try {
    const data = JSON.parse(trimmed) as T & { error?: string };
    if (status >= 200 && status < 300) {
      return data;
    }
    throw new Error(data.error || `Upload failed (status ${status}).`);
  } catch (err) {
    if (err instanceof Error && !err.message.includes('JSON')) {
      throw err;
    }
    if (status === 413) {
      throw new Error('File is too large for single upload. Please retry.');
    }
    if (status === 401 || status === 403 || trimmed.startsWith('<')) {
      throw new Error('Session expired or server restarting. Please refresh and try again.');
    }
    throw new Error(`Upload error (${status}). Please try again.`);
  }
}

async function compressImageIfNeeded(file: File): Promise<File> {
  const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif|avif|bmp)$/i.test(file.name);
  const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
  if (!isImage || isGif) return file;

  // Compress large or non-standard mobile images (e.g. 12MP camera JPG/HEIC) to fast JPEG
  const shouldOptimize =
    file.size > 400 * 1024 ||
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type.toLowerCase());
  if (!shouldOptimize) return file;

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('decode failed'));
        el.src = objectUrl;
      });

      const maxDim = 1600;
      let { naturalWidth: w, naturalHeight: h } = img;
      if (!w || !h) return file;
      if (w > maxDim || h > maxDim) {
        const scale = maxDim / Math.max(w, h);
        w = Math.round(w * scale);
        h = Math.round(h * scale);
      }

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;
      ctx.drawImage(img, 0, 0, w, h);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.86)
      );
      if (!blob || blob.size === 0) return file;
      // Keep original if already smaller and standard JPEG/PNG/WebP
      if (blob.size >= file.size && ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        return file;
      }

      const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
      return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return file;
  }
}

function sendXhrMultipart<T>(
  endpoint: string,
  file: File,
  token: string,
  userId: string,
  onProgress?: (percent: number) => void
): Promise<T> {
  const formData = new FormData();
  formData.append('file', file);

  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint, true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('x-user-id', userId);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        resolve(parseServerResponse<T>(xhr.responseText, xhr.status));
      } catch (err) {
        reject(err);
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading file.'));
    };

    xhr.send(formData);
  });
}

function sendChunkWithProgress(
  chunk: Blob,
  token: string,
  userId: string,
  uploadId: string,
  chunkIndex: number,
  onChunkProgress: (loadedBytes: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload/chunk', true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('x-user-id', userId);
    xhr.setRequestHeader('x-upload-id', uploadId);
    xhr.setRequestHeader('x-chunk-index', String(chunkIndex));
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onChunkProgress(event.loaded);
      }
    };

    xhr.onload = () => {
      try {
        parseServerResponse<{ ok: boolean }>(xhr.responseText, xhr.status);
        resolve();
      } catch (err) {
        reject(err);
      }
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading chunk.'));
    };

    xhr.send(chunk);
  });
}

async function uploadFileInChunks(
  file: File,
  token: string,
  userId: string,
  onProgress?: (percent: number) => void
): Promise<UploadResult> {
  const totalChunks = Math.ceil(file.size / CHUNK_SIZE);

  const initRes = await fetch('/api/upload/init', {
    method: 'POST',
    credentials: 'include',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-user-id': userId,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fileName: file.name || 'media.mp4',
      mimeType: file.type || '',
      totalChunks,
      totalSize: file.size,
    }),
  });
  const initRaw = await initRes.text();
  const { uploadId } = parseServerResponse<{ uploadId: string }>(initRaw, initRes.status);

  let uploadedBytesBefore = 0;
  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_SIZE;
    const end = Math.min(file.size, start + CHUNK_SIZE);
    const chunk = file.slice(start, end);

    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await sendChunkWithProgress(chunk, token, userId, uploadId, i, (loaded) => {
          if (onProgress) {
            const totalLoaded = Math.min(file.size, uploadedBytesBefore + loaded);
            onProgress(Math.min(99, Math.round((totalLoaded / file.size) * 100)));
          }
        });
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
    }
    if (lastErr) {
      throw lastErr instanceof Error ? lastErr : new Error('Failed to upload video chunk.');
    }

    uploadedBytesBefore += chunk.size;
    if (onProgress) {
      onProgress(Math.min(99, Math.round((uploadedBytesBefore / file.size) * 100)));
    }
  }

  const completeRes = await fetch('/api/upload/complete', {
    method: 'POST',
    credentials: 'include',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-user-id': userId,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ uploadId }),
  });
  const completeRaw = await completeRes.text();
  const result = parseServerResponse<UploadResult>(completeRaw, completeRes.status);
  if (onProgress) onProgress(100);
  return result;
}

export async function uploadMediaFile(
  rawFile: File,
  onProgress?: (percent: number) => void
): Promise<UploadResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in before uploading files.');
  }

  const file = await compressImageIfNeeded(rawFile);
  const token = await currentUser.getIdToken();

  if (file.size > CHUNK_SIZE) {
    return uploadFileInChunks(file, token, currentUser.uid, onProgress);
  }

  // Single-request upload with 1 automatic retry for transient network hiccups
  try {
    return await sendXhrMultipart<UploadResult>(
      '/api/upload',
      file,
      token,
      currentUser.uid,
      onProgress
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('Network error') || msg.includes('restarting') || msg.includes('502') || msg.includes('503')) {
      await new Promise((r) => setTimeout(r, 1000));
      return sendXhrMultipart<UploadResult>(
        '/api/upload',
        file,
        token,
        currentUser.uid,
        onProgress
      );
    }
    throw err;
  }
}

function sendDirectGofileUpload(
  file: File,
  onProgress?: (percent: number) => void
): Promise<GofileUploadResult> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', file, file.name);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', 'https://upload.gofile.io/contents/uploadfile', true);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as {
          status?: string;
          data?: {
            downloadPage?: string;
            name?: string;
            size?: number;
            id?: string;
          };
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.status === 'ok' && parsed.data?.downloadPage) {
          if (onProgress) onProgress(100);
          resolve({
            downloadPage: parsed.data.downloadPage,
            fileName: parsed.data.name || file.name,
            size: parsed.data.size || file.size,
            id: parsed.data.id || '',
          });
        } else {
          reject(new Error('Direct GoFile upload failed.'));
        }
      } catch {
        reject(new Error('Unexpected GoFile response.'));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during GoFile upload.'));
    xhr.send(formData);
  });
}

export async function uploadToGofile(
  file: File,
  onProgress?: (percent: number) => void
): Promise<GofileUploadResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in before uploading files.');
  }

  try {
    return await sendDirectGofileUpload(file, onProgress);
  } catch (directErr) {
    if (file.size > 30 * 1024 * 1024) {
      throw directErr instanceof Error
        ? directErr
        : new Error('Unable to upload large file to GoFile.');
    }
    const token = await currentUser.getIdToken();
    return sendXhrMultipart<GofileUploadResult>(
      '/api/gofile/upload',
      file,
      token,
      currentUser.uid,
      onProgress
    );
  }
}
