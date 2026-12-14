import React from 'react';
import type { ProjectManifestEntry } from '@texmesh/protocol';
import { MaterialIcon } from '../../../overleaf/MaterialIcon.js';
import { NodeApi } from '../../../texmesh/api/index.js';
import { useI18n } from '../../../texmesh/i18n/I18nContext.js';

export const FileView: React.FC<{
  file: ProjectManifestEntry;
  projectId: string;
  nodeUrl: string;
  token: string;
}> = ({ file, projectId, nodeUrl, token }) => {
  const { t } = useI18n();
  const filename = file.path.split('/').pop();
  const blobHash = file.blobHash!;

  return (
    <div className="h-100 d-flex flex-column align-items-center justify-content-center p-3 gap-2">
      <div className="d-flex align-items-center justify-content-between w-100 px-2">
        <span className="small font-monospace text-muted">{file.path}</span>
        <a
          href={NodeApi.blobUrl(nodeUrl, token, blobHash, file.mimeType, filename, projectId)}
          download={filename}
          className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
        >
          <MaterialIcon type="download" style={{ fontSize: '15px' }} />
          <span>{t('common.download')}</span>
        </a>
      </div>
      {/\.(png|jpe?g|gif|svg|webp)$/i.test(file.path) ? (
        <img
          src={NodeApi.blobUrl(nodeUrl, token, blobHash, file.mimeType, undefined, projectId)}
          alt={file.path}
          className="img-fluid rounded shadow-sm border"
          style={{ maxHeight: '72vh' }}
        />
      ) : /\.pdf$/i.test(file.path) ? (
        <iframe
          title={file.path}
          src={NodeApi.blobUrl(nodeUrl, token, blobHash, 'application/pdf', undefined, projectId)}
          className="w-100 flex-grow-1 border rounded"
          style={{ minHeight: '65vh' }}
        />
      ) : (
        <div className="text-muted small py-5">Binary asset ({file.size ?? 0} bytes)</div>
      )}
    </div>
  );
};
