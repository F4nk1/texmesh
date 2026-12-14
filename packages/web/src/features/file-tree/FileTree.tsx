import React, { useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import type { ProjectManifestEntry } from '@texmesh/protocol';
import { MaterialIcon } from '../../overleaf/MaterialIcon.js';
import { useI18n } from '../../texmesh/i18n/I18nContext.js';

export interface FileTreeProps {
  files: ProjectManifestEntry[];
  activeFileId: string | null;
  mainFile: string;
  canEdit: boolean;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onSelect: (entry: ProjectManifestEntry) => void;
  onCreateFile: (filePath: string) => void;
  onCreateFolder: (folderPath: string) => void;
  onUploadFile: (file: File, targetFolder?: string) => Promise<void>;
  onOpenZipUpload?: () => void;
  onImportZip?: (file: File) => Promise<void>;
  onRename: (entry: ProjectManifestEntry) => void;
  onRenameFolder?: (folderPath: string) => void;
  onMoveFile?: (entry: ProjectManifestEntry, targetFolder: string) => void;
  onDownloadFile?: (entry: ProjectManifestEntry) => void;
  onDelete: (entry: ProjectManifestEntry) => void;
  onDeleteFolder?: (folderPath: string) => void;
  onSetMainFile: (filePath: string) => void;
}

interface TreeNode {
  name: string;
  fullPath: string;
  isFolder: boolean;
  entry?: ProjectManifestEntry;
  children: TreeNode[];
}

function buildTree(files: ProjectManifestEntry[]): TreeNode[] {
  const root: TreeNode[] = [];
  const folderMap = new Map<string, TreeNode>();

  const ensureFolder = (parts: string[]): TreeNode[] => {
    let curList = root;
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      let folder = folderMap.get(acc);
      if (!folder) {
        folder = { name: part, fullPath: acc, isFolder: true, children: [] };
        folderMap.set(acc, folder);
        curList.push(folder);
      }
      curList = folder.children;
    }
    return curList;
  };

  for (const entry of files) {
    const parts = entry.path.split('/').filter(Boolean);
    if (entry.kind === 'folder') {
      ensureFolder(parts);
      const folderNode = folderMap.get(entry.path);
      if (folderNode) folderNode.entry = entry;
      continue;
    }
    const fileName = parts.pop() ?? entry.path;
    const targetList = ensureFolder(parts);
    targetList.push({
      name: fileName,
      fullPath: entry.path,
      isFolder: false,
      entry,
      children: [],
    });
  }

  const sortNodes = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) {
      if (n.children.length > 0) sortNodes(n.children);
    }
  };
  sortNodes(root);
  return root;
}

function getFileIcon(entry: ProjectManifestEntry): string {
  if (entry.kind === 'folder') return 'folder';
  if (entry.kind === 'blob') {
    if (/\.(png|jpe?g|gif|svg|webp)$/i.test(entry.path)) return 'image';
    if (/\.pdf$/i.test(entry.path)) return 'picture_as_pdf';
    return 'insert_drive_file';
  }
  if (/\.bib$/i.test(entry.path)) return 'menu_book';
  return 'description';
}

export const FileTree: React.FC<FileTreeProps> = ({
  files,
  activeFileId,
  mainFile,
  canEdit,
  collapsed: controlledCollapsed,
  onToggleCollapsed,
  onSelect,
  onCreateFile,
  onCreateFolder,
  onUploadFile,
  onOpenZipUpload,
  onImportZip,
  onRename,
  onRenameFolder,
  onMoveFile,
  onDownloadFile,
  onDelete,
  onDeleteFolder,
  onSetMainFile,
}) => {
  const { t } = useI18n();
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const collapsed = controlledCollapsed ?? internalCollapsed;
  const toggleCollapsed = () => {
    if (onToggleCollapsed) onToggleCollapsed();
    else setInternalCollapsed((v) => !v);
  };

  const [closedFolders, setClosedFolders] = useState<Set<string>>(new Set());
  const [creatingKind, setCreatingKind] = useState<'file' | 'folder' | null>(null);
  const [newPath, setNewPath] = useState('');
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const [dragOverRoot, setDragOverRoot] = useState(false);
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const tree = useMemo(() => buildTree(files), [files]);

  const toggleFolder = (path: string) => {
    setClosedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newPath.trim().replace(/^\/+|\/+$/g, '');
    if (!cleaned) return;
    if (creatingKind === 'folder') {
      onCreateFolder(cleaned);
    } else {
      onCreateFile(cleaned);
    }
    setNewPath('');
    setCreatingKind(null);
  };

  const handleDropExternalFiles = async (fileList: FileList | null, targetFolder?: string) => {
    if (!canEdit || !fileList || fileList.length === 0) return;
    for (const file of Array.from(fileList)) {
      if (file.name.toLowerCase().endsWith('.zip') && onImportZip) {
        await onImportZip(file);
      } else {
        await onUploadFile(file, targetFolder);
      }
    }
  };

  const handleInternalDrop = (e: React.DragEvent, targetFolder: string) => {
    const fileId = e.dataTransfer.getData('text/x-texmesh-file-id');
    if (fileId && onMoveFile) {
      e.preventDefault();
      e.stopPropagation();
      const entry = files.find((f) => f.fileId === fileId);
      if (entry && entry.kind !== 'folder') {
        onMoveFile(entry, targetFolder);
      }
      return true;
    }
    return false;
  };

  const renderNodes = (nodes: TreeNode[], depth = 0) => (
    <ul
      className={classNames('list-unstyled mb-0 file-tree-folder-list', {
        'file-tree-list': depth === 0,
      })}
    >
      <div className="file-tree-folder-list-inner">
        {nodes.map((node) => {
          if (node.isFolder) {
            const isOpen = !closedFolders.has(node.fullPath);
            const isHoverDrop = dragOverFolder === node.fullPath;
            const folderMenuId = `folder:${node.fullPath}`;

            return (
              <li
                key={node.fullPath}
                className="position-relative"
                onDragOver={(e) => {
                  if (!canEdit) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOverFolder(node.fullPath);
                }}
                onDragLeave={(e) => {
                  e.stopPropagation();
                  if (dragOverFolder === node.fullPath) setDragOverFolder(null);
                }}
                onDrop={(e) => {
                  setDragOverFolder(null);
                  if (handleInternalDrop(e, node.fullPath)) return;
                  e.preventDefault();
                  e.stopPropagation();
                  void handleDropExternalFiles(e.dataTransfer.files, node.fullPath);
                }}
              >
                <div
                  className="d-flex align-items-center justify-content-between px-1 rounded"
                  style={{
                    height: '28px',
                    cursor: 'pointer',
                    color: 'var(--file-tree-item-color)',
                    fontSize: 'var(--font-size-02)',
                    backgroundColor: isHoverDrop ? 'var(--bg-accent-03)' : 'transparent',
                    outline: isHoverDrop ? '1px dashed var(--green-60)' : 'none',
                  }}
                  onClick={() => toggleFolder(node.fullPath)}
                >
                  <div className="d-flex align-items-center gap-1 min-w-0 flex-grow-1">
                    <MaterialIcon
                      type={isOpen ? 'keyboard_arrow_down' : 'keyboard_arrow_right'}
                      style={{ fontSize: '18px' }}
                    />
                    <MaterialIcon
                      type={isOpen ? 'folder_open' : 'folder'}
                      style={{ fontSize: '18px', color: 'var(--file-tree-icon-colour)' }}
                    />
                    <span className="text-truncate">{node.name}</span>
                  </div>

                  {canEdit && (
                    <button
                      type="button"
                      className="btn btn-sm p-0 border-0 bg-transparent d-inline-flex align-items-center"
                      style={{ color: 'inherit', opacity: 0.7 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenuKey((cur) => (cur === folderMenuId ? null : folderMenuId));
                      }}
                    >
                      <MaterialIcon type="more_vert" style={{ fontSize: '16px' }} />
                    </button>
                  )}
                </div>

                {menuKey === folderMenuId && (
                  <>
                    <div className="ol-dropdown-backdrop" onClick={() => setMenuKey(null)} />
                    <ul
                      className="dropdown-menu show shadow"
                      style={{ right: 4, top: '28px', left: 'auto', zIndex: 1060, minWidth: '170px' }}
                    >
                      <li>
                        <button
                          type="button"
                          className="dropdown-item d-flex align-items-center gap-2"
                          onClick={() => {
                            setMenuKey(null);
                            setCreatingKind('file');
                            setNewPath(`${node.fullPath}/new.tex`);
                          }}
                        >
                          <MaterialIcon type="note_add" style={{ fontSize: '16px' }} />
                          <span>{t('tree.newFile')}</span>
                        </button>
                      </li>
                      {onRenameFolder && (
                        <li>
                          <button
                            type="button"
                            className="dropdown-item d-flex align-items-center gap-2"
                            onClick={() => {
                              setMenuKey(null);
                              onRenameFolder(node.fullPath);
                            }}
                          >
                            <MaterialIcon type="edit" style={{ fontSize: '16px' }} />
                            <span>{t('common.rename')}</span>
                          </button>
                        </li>
                      )}
                      {onDeleteFolder && (
                        <>
                          <li>
                            <hr className="dropdown-divider" />
                          </li>
                          <li>
                            <button
                              type="button"
                              className="dropdown-item text-danger d-flex align-items-center gap-2"
                              onClick={() => {
                                setMenuKey(null);
                                onDeleteFolder(node.fullPath);
                              }}
                            >
                              <MaterialIcon type="delete" style={{ fontSize: '16px' }} />
                              <span>{t('common.delete')}</span>
                            </button>
                          </li>
                        </>
                      )}
                    </ul>
                  </>
                )}

                {isOpen &&
                  (node.children.length > 0 ? (
                    renderNodes(node.children, depth + 1)
                  ) : (
                    <div
                      className="ps-4 py-1 text-muted fst-italic"
                      style={{ fontSize: '11px', opacity: 0.7 }}
                    >
                      {t('tree.emptyFolder')}
                    </div>
                  ))}
              </li>
            );
          }

          const entry = node.entry!;
          const selected = entry.fileId === activeFileId;
          const isMain = entry.path === mainFile;

          return (
            <li key={entry.fileId} className="position-relative">
              <div
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/x-texmesh-file', entry.path);
                  e.dataTransfer.setData('text/x-texmesh-file-id', entry.fileId);
                  e.dataTransfer.effectAllowed = 'copyMove';
                }}
                className="d-flex align-items-center justify-content-between px-2 rounded"
                style={{
                  height: '28px',
                  cursor: 'pointer',
                  fontSize: 'var(--font-size-02)',
                  backgroundColor: selected ? 'var(--file-tree-item-selected-bg)' : 'transparent',
                  color: selected
                    ? 'var(--file-tree-item-selected-color)'
                    : 'var(--file-tree-item-color)',
                  fontWeight: selected ? 600 : 400,
                }}
                onClick={() => onSelect(entry)}
              >
                <div className="d-flex align-items-center gap-2 min-w-0 flex-grow-1">
                  <MaterialIcon
                    type={getFileIcon(entry)}
                    style={{
                      fontSize: '18px',
                      color: selected
                        ? 'var(--file-tree-item-selected-color)'
                        : 'var(--file-tree-icon-colour)',
                    }}
                  />
                  <span className="text-truncate">{node.name}</span>
                  {isMain && (
                    <span
                      className="badge"
                      title={t('settings.mainDoc')}
                      style={{
                        fontSize: '10px',
                        padding: '1px 5px',
                        backgroundColor: 'var(--green-70)',
                        color: '#fff',
                      }}
                    >
                      main
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  className="btn btn-sm p-0 border-0 bg-transparent d-inline-flex align-items-center"
                  style={{ color: 'inherit', opacity: 0.7 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuKey((cur) => (cur === entry.fileId ? null : entry.fileId));
                  }}
                >
                  <MaterialIcon type="more_vert" style={{ fontSize: '16px' }} />
                </button>
              </div>

              {menuKey === entry.fileId && (
                <>
                  <div className="ol-dropdown-backdrop" onClick={() => setMenuKey(null)} />
                  <ul
                    className="dropdown-menu show shadow"
                    style={{ right: 4, top: '100%', left: 'auto', zIndex: 1060, minWidth: '175px' }}
                  >
                    {onDownloadFile && (
                      <li>
                        <button
                          type="button"
                          className="dropdown-item d-flex align-items-center gap-2"
                          onClick={() => {
                            setMenuKey(null);
                            onDownloadFile(entry);
                          }}
                        >
                          <MaterialIcon type="download" style={{ fontSize: '16px' }} />
                          <span>{t('common.download')}</span>
                        </button>
                      </li>
                    )}
                    {canEdit && (
                      <li>
                        <button
                          type="button"
                          className="dropdown-item d-flex align-items-center gap-2"
                          onClick={() => {
                            setMenuKey(null);
                            onRename(entry);
                          }}
                        >
                          <MaterialIcon type="edit" style={{ fontSize: '16px' }} />
                          <span>{t('common.rename')}</span>
                        </button>
                      </li>
                    )}
                    {canEdit && entry.kind === 'doc' && entry.path.endsWith('.tex') && !isMain && (
                      <li>
                        <button
                          type="button"
                          className="dropdown-item d-flex align-items-center gap-2"
                          onClick={() => {
                            setMenuKey(null);
                            onSetMainFile(entry.path);
                          }}
                        >
                          <MaterialIcon type="star" style={{ fontSize: '16px' }} />
                          <span>{t('tree.setMainFile')}</span>
                        </button>
                      </li>
                    )}
                    {canEdit && (
                      <>
                        <li>
                          <hr className="dropdown-divider" />
                        </li>
                        <li>
                          <button
                            type="button"
                            className="dropdown-item text-danger d-flex align-items-center gap-2"
                            onClick={() => {
                              setMenuKey(null);
                              onDelete(entry);
                            }}
                          >
                            <MaterialIcon type="delete" style={{ fontSize: '16px' }} />
                            <span>{t('common.delete')}</span>
                          </button>
                        </li>
                      </>
                    )}
                  </ul>
                </>
              )}
            </li>
          );
        })}
      </div>
    </ul>
  );

  return (
    <div
      className={classNames('file-tree-panel d-flex flex-column h-100', {
        'file-tree-panel-collapsed': collapsed,
      })}
      style={{
        backgroundColor: dragOverRoot ? 'var(--bg-accent-03)' : 'var(--file-tree-bg)',
        outline: dragOverRoot ? '2px dashed var(--green-60)' : 'none',
        outlineOffset: '-3px',
      }}
      onDragOver={(e) => {
        if (!canEdit) return;
        e.preventDefault();
        setDragOverRoot(true);
      }}
      onDragLeave={() => setDragOverRoot(false)}
      onDrop={(e) => {
        setDragOverRoot(false);
        setDragOverFolder(null);
        if (handleInternalDrop(e, '')) return;
        e.preventDefault();
        void handleDropExternalFiles(e.dataTransfer.files);
      }}
    >
      <div className="file-tree-toolbar">
        <button
          type="button"
          className="file-tree-expand-collapse-button"
          onClick={toggleCollapsed}
        >
          <MaterialIcon
            type={collapsed ? 'keyboard_arrow_right' : 'keyboard_arrow_down'}
            style={{ fontSize: '18px', marginRight: '4px' }}
          />
          <h4>{t('ide.railFiles')}</h4>
        </button>

        {canEdit && (
          <div className="file-tree-toolbar-action-buttons">
            <button
              type="button"
              className="btn btn-sm border-0 bg-transparent file-tree-toolbar-action-button"
              title={t('tree.newFile')}
              onClick={() => {
                if (collapsed) toggleCollapsed();
                setCreatingKind('file');
                setNewPath('sections/intro.tex');
              }}
            >
              <MaterialIcon type="note_add" style={{ fontSize: '18px' }} />
            </button>
            <button
              type="button"
              className="btn btn-sm border-0 bg-transparent file-tree-toolbar-action-button"
              title={t('tree.newFolder')}
              onClick={() => {
                if (collapsed) toggleCollapsed();
                setCreatingKind('folder');
                setNewPath('figures');
              }}
            >
              <MaterialIcon type="create_new_folder" style={{ fontSize: '18px' }} />
            </button>
            <button
              type="button"
              className="btn btn-sm border-0 bg-transparent file-tree-toolbar-action-button"
              title={t('tree.uploadFiles')}
              onClick={() => uploadInputRef.current?.click()}
            >
              <MaterialIcon type="upload" style={{ fontSize: '18px' }} />
            </button>
            {onOpenZipUpload && (
              <button
                type="button"
                className="btn btn-sm border-0 bg-transparent file-tree-toolbar-action-button"
                title={t('ide.importZip')}
                onClick={onOpenZipUpload}
              >
                <MaterialIcon type="folder_zip" style={{ fontSize: '18px' }} />
              </button>
            )}
            <input
              ref={uploadInputRef}
              type="file"
              multiple
              className="d-none"
              onChange={(e) => {
                void handleDropExternalFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
        )}
      </div>

      {!collapsed && creatingKind && (
        <form onSubmit={handleCreateSubmit} className="px-2 pb-2">
          <div className="input-group input-group-sm">
            <input
              autoFocus
              type="text"
              className="form-control form-control-sm"
              placeholder={creatingKind === 'folder' ? 'figures' : 'sections/intro.tex'}
              value={newPath}
              onChange={(e) => setNewPath(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setCreatingKind(null);
              }}
            />
            <button type="submit" className="btn btn-primary btn-sm">
              {t('common.create')}
            </button>
          </div>
        </form>
      )}

      {!collapsed && (
        <div className="flex-grow-1 overflow-auto pe-2 pb-2">
          {tree.length === 0 ? (
            <div className="px-3 py-3 small text-muted">—</div>
          ) : (
            renderNodes(tree, 0)
          )}
        </div>
      )}
    </div>
  );
};
