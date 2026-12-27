import React, { useCallback, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { ProjectView } from '@/lib/types';
import { projectWriteUp } from '@/lib/writeup';
import { Modal } from './Modal';

interface Props {
  project: ProjectView;
  onClose: () => void;
  onToast: (title: string, message: string, type?: 'success' | 'alert' | 'info') => void;
}

/** A first draft of the submission write-up, from the project's own details, to edit and copy into Devpost */
export const WriteUpDraft: React.FC<Props> = ({ project, onClose, onToast }) => {
  const [text, setText] = useState(() => projectWriteUp(project));
  const close = useCallback(() => onClose(), [onClose]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      onToast('Write-up copied', 'Paste it into your submission and fill in the parts in [brackets].');
    } catch {
      onToast('Could not copy', 'Select the text and copy it yourself.', 'info');
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.title.replace(/[^\w-]+/g, '-').slice(0, 60) || 'project'}-write-up.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal title="Draft write-up" onClose={close} size="lg">
      <div className="px-6 py-6 space-y-3">
        <p className="text-sm text-ink-2">
          Put together from this project's pitch, description, tech stack, finished cards, milestones, team and links.
          Fill in the parts in [brackets], then paste it into Devpost or your submission form.
        </p>
        <label htmlFor="writeup" className="sr-only">
          Write-up
        </label>
        <textarea id="writeup" rows={18} value={text} onChange={(e) => setText(e.target.value)} className="field font-mono text-xs resize-y" />
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={copy} className="btn btn-primary">
            <Copy className="w-4 h-4" />
            Copy
          </button>
          <button type="button" onClick={download} className="btn btn-secondary">
            <Download className="w-4 h-4" />
            Download .md
          </button>
          <button type="button" onClick={() => setText(projectWriteUp(project))} className="btn btn-ghost">
            Start again
          </button>
        </div>
      </div>
    </Modal>
  );
};
