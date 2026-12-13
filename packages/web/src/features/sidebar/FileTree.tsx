import React, { useRef } from 'react';
import {
  FileCode2,
  FileImage,
  FileText,
  FolderOpen,
  Plus,
  Trash2,
  Upload,
  Pencil,
  Star,
} from 'lucide-react';
import type { ProjectManifestEntry } from '@texmesh/protocol';

export interface FileTreeProps {
  files: ProjectManifestEntry[];
  activeFileId: string | null;
  mainFile: string;
  canEdit: boolean;
  onSelect: (entry: ProjectManifestEntry) => void;
  onCreateFile: (filePath: string) => void;
  onUploadBlob: (file: File) => void;
  onRename: (entry: ProjectManifestEntry) => void;
  onDelete: (entry: ProjectManifestEntry) => void;
  onSetMainFile: (filePath: string) => void;
}

export const FileTree: React.FC<FileTreeProps> = ({
  files,
  activeFileId,
  mainFile,
  canEdit,
  onSelect,
  onCreateFile,
  onUploadBlob,
  onRename,
  onDelete,
  onSetMainFile,
}) => {
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const handleNewFile = () => {
    const name = window.prompt('Ruta del nuevo archivo (ej. chapters/intro.tex o refs.bib):', 'nuevo.tex');
    if (name && name.trim()) {
      onCreateFile(name.trim());
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          <FolderOpen className="w-3.5 h-3.5 text-sky-400" /> Archivos
        </span>
        {canEdit && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleNewFile}
              className="p-1 rounded hover:bg-slate-800 text-slate-300 hover:text-sky-400 cursor-pointer"
              title="Nuevo archivo de texto (.tex / .bib / .sty)"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => uploadInputRef.current?.click()}
              className="p-1 rounded hover:bg-slate-800 text-slate-300 hover:text-amber-400 cursor-pointer"
              title="Subir imagen o binario (CAS SHA-256)"
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
            <input
              ref={uploadInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadBlob(file);
                e.target.value = '';
              }}
            />
          </div>
        )}
      </div>

      <ul className="flex-1 overflow-auto p-1.5 space-y-0.5 text-xs">
        {files.map((entry) => {
          const isActive = entry.fileId === activeFileId;
          const isMain = entry.path === mainFile;
          const isTex = entry.path.toLowerCase().endsWith('.tex');
          return (
            <li
              key={entry.fileId}
              className={`group flex items-center justify-between rounded-md px-2 py-1.5 transition-colors ${
                isActive
                  ? 'bg-sky-600/20 text-sky-200 border border-sky-500/40'
                  : 'text-slate-300 hover:bg-slate-800/70 border border-transparent'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelect(entry)}
                className="flex items-center gap-1.5 truncate flex-1 text-left cursor-pointer"
              >
                {entry.kind === 'blob' ? (
                  <FileImage className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                ) : isTex ? (
                  <FileCode2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                )}
                <span className="truncate font-mono">{entry.path}</span>
                {isMain && (
                  <span className="text-[10px] px-1 py-0.2 rounded bg-sky-900/70 text-sky-300 shrink-0">
                    main
                  </span>
                )}
              </button>

              {canEdit && (
                <div className="hidden group-hover:flex items-center gap-0.5 ml-1 shrink-0">
                  {isTex && !isMain && (
                    <button
                      type="button"
                      onClick={() => onSetMainFile(entry.path)}
                      className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-amber-300 cursor-pointer"
                      title="Establecer como archivo raíz"
                    >
                      <Star className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRename(entry)}
                    className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-slate-100 cursor-pointer"
                    title="Renombrar"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(entry)}
                    className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-rose-400 cursor-pointer"
                    title="Eliminar"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};
