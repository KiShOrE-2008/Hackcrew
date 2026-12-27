import React, { useEffect, useRef, useState } from 'react';
import { FileText, Paperclip, Trash2 } from 'lucide-react';
import { upload } from '@vercel/blob/client';
import { api } from '@/lib/api';
import { AttachmentView } from '@/lib/types';

interface Props {
  kind: 'hackathon' | 'project';
  parentId: string;
  itemId: string;
}

const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT = 'image/*,application/pdf,.txt,.md,.csv,.zip,.json,.pptx,.docx,.xlsx';

const sizeText = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const isImage = (f: AttachmentView) => /^image\/(png|jpeg|gif|webp|avif)$/.test(f.contentType);

/** Files on one task or card: pictures shown as thumbnails, everything else as a download */
export const Attachments: React.FC<Props> = ({ kind, parentId, itemId }) => {
  const [files, setFiles] = useState<AttachmentView[] | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    api
      .files(kind, parentId, itemId)
      .then((r) => {
        if (!live) return;
        setFiles(r.files);
        setEnabled(r.enabled);
      })
      .catch(() => live && setFiles([]));
    return () => {
      live = false;
    };
  }, [kind, parentId, itemId]);

  const pick = async (file: File) => {
    setError(null);
    if (file.size > MAX_BYTES) {
      setError('Files can be up to 10 MB.');
      return;
    }
    setProgress(0);
    try {
      const safeName = file.name.replace(/[^\w.-]+/g, '-').slice(-80) || 'file';
      const blob = await upload(`cards/${kind}/${parentId}/${encodeURIComponent(itemId)}/${safeName}`, file, {
        access: 'private',
        handleUploadUrl: '/api/files/upload',
        clientPayload: JSON.stringify({ kind, id: parentId, itemId }),
        onUploadProgress: (p) => setProgress(p.percentage),
      });
      const saved = await api.recordFile({ kind, id: parentId, itemId, url: blob.url, pathname: blob.pathname, name: file.name });
      setFiles((list) => [saved, ...(list ?? [])]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not upload the file.');
    } finally {
      setProgress(null);
      if (input.current) input.current.value = '';
    }
  };

  const remove = async (f: AttachmentView) => {
    if (!confirm(`Remove "${f.name}"?`)) return;
    try {
      await api.deleteFile(f.id);
      setFiles((list) => (list ?? []).filter((x) => x.id !== f.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove the file.');
    }
  };

  if (files === null) return null;
  if (!enabled && files.length === 0) return null;

  return (
    <div className="space-y-2">
      {files.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2" aria-label="Files">
          {files.map((f) => (
            <li key={f.id} className="group relative rounded-lg border border-rule overflow-hidden">
              <a href={api.fileUrl(f.id)} target="_blank" rel="noopener noreferrer" className="block">
                {isImage(f) ? (
                  <img src={api.fileUrl(f.id)} alt={f.name} loading="lazy" className="h-20 w-full object-cover bg-sunken" />
                ) : (
                  <span className="h-20 flex items-center justify-center bg-sunken text-ink-3" aria-hidden="true">
                    <FileText className="w-7 h-7" />
                  </span>
                )}
                <span className="block px-2 py-1.5">
                  <span className="block truncate text-xs font-medium">{f.name}</span>
                  <span className="block text-[0.6875rem] text-ink-3">
                    {sizeText(f.size)} · {f.uploaderName}
                  </span>
                </span>
              </a>
              {f.canRemove && (
                <button
                  type="button"
                  onClick={() => remove(f)}
                  className="icon-btn absolute right-1 top-1 bg-surface/90 hover:text-danger"
                  aria-label={`Remove ${f.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {enabled && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={input}
              type="file"
              accept={ACCEPT}
              className="sr-only"
              id={`file-${itemId}`}
              onChange={(e) => e.target.files?.[0] && void pick(e.target.files[0])}
            />
            <label htmlFor={`file-${itemId}`} className={`btn btn-secondary text-sm py-1.5 cursor-pointer ${progress !== null ? 'opacity-60 pointer-events-none' : ''}`}>
              <Paperclip className="w-4 h-4" />
              {progress !== null ? `Uploading ${Math.round(progress)}%` : 'Attach a file'}
            </label>
            <span className="text-xs text-ink-3">Pictures, PDFs and documents, up to 10 MB</span>
          </div>
        )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
};
