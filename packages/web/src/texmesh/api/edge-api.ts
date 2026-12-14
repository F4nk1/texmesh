import type {
  InviteRecord,
  LatexCompiler,
  LeaderInfo,
  NodeDescriptor,
  NodeHostTokenRecord,
  PeerRole,
  ProjectMemberInfo,
  ProjectSummary,
  ProjectTag,
  UserProfile,
} from '@texmesh/protocol';
import { apiJson } from './session-storage.js';

export const EdgeApi = {
  register(
    edgeUrl: string,
    input: { email: string; password: string; alias: string; inviteCode?: string }
  ) {
    return apiJson<{ user: UserProfile; token: string }>(edgeUrl, '/api/auth/register', {
      method: 'POST',
      body: input,
    });
  },
  login(edgeUrl: string, input: { email: string; password: string }) {
    return apiJson<{ user: UserProfile; token: string }>(edgeUrl, '/api/auth/login', {
      method: 'POST',
      body: input,
    });
  },
  me(edgeUrl: string, token: string) {
    return apiJson<{ user: UserProfile }>(edgeUrl, '/api/auth/me', { token });
  },
  refreshSession(edgeUrl: string, token: string) {
    return apiJson<{ user: UserProfile; token: string }>(edgeUrl, '/api/auth/refresh', {
      method: 'POST',
      token,
    });
  },
  getLeader(edgeUrl: string) {
    return apiJson<LeaderInfo>(edgeUrl, '/api/leader');
  },
  listNodes(edgeUrl: string, token: string) {
    return apiJson<{ nodes: NodeDescriptor[] }>(edgeUrl, '/api/nodes', { token });
  },
  listNodeTokens(edgeUrl: string, token: string) {
    return apiJson<{ tokens: NodeHostTokenRecord[] }>(edgeUrl, '/api/nodes/tokens', { token });
  },
  createNodeToken(edgeUrl: string, token: string, input: { label?: string; ttlDays?: number }) {
    return apiJson<{ token: string; record: NodeHostTokenRecord }>(edgeUrl, '/api/nodes/tokens', {
      method: 'POST',
      token,
      body: input,
    });
  },
  revokeNodeToken(edgeUrl: string, token: string, tokenId: string) {
    return apiJson<{ revoked: boolean; id: string }>(
      edgeUrl,
      `/api/nodes/tokens/${encodeURIComponent(tokenId)}`,
      { method: 'DELETE', token }
    );
  },
  listTags(edgeUrl: string, token: string) {
    return apiJson<{ tags: ProjectTag[] }>(edgeUrl, '/api/tags', { token });
  },
  createTag(edgeUrl: string, token: string, input: { name: string; color?: string }) {
    return apiJson<{ tag: ProjectTag }>(edgeUrl, '/api/tags', {
      method: 'POST',
      token,
      body: input,
    });
  },
  updateTag(
    edgeUrl: string,
    token: string,
    tagId: string,
    patch: { name?: string; color?: string }
  ) {
    return apiJson<{ tag: ProjectTag }>(edgeUrl, `/api/tags/${encodeURIComponent(tagId)}`, {
      method: 'PATCH',
      token,
      body: patch,
    });
  },
  deleteTag(edgeUrl: string, token: string, tagId: string) {
    return apiJson<{ deleted: boolean; id: string }>(
      edgeUrl,
      `/api/tags/${encodeURIComponent(tagId)}`,
      { method: 'DELETE', token }
    );
  },
  assignProjectTag(edgeUrl: string, token: string, tagId: string, projectId: string) {
    return apiJson<{ ok: boolean }>(
      edgeUrl,
      `/api/tags/${encodeURIComponent(tagId)}/projects/${encodeURIComponent(projectId)}`,
      { method: 'POST', token }
    );
  },
  removeProjectTag(edgeUrl: string, token: string, tagId: string, projectId: string) {
    return apiJson<{ ok: boolean }>(
      edgeUrl,
      `/api/tags/${encodeURIComponent(tagId)}/projects/${encodeURIComponent(projectId)}`,
      { method: 'DELETE', token }
    );
  },
  listProjects(edgeUrl: string, token: string) {
    return apiJson<{ projects: ProjectSummary[] }>(edgeUrl, '/api/projects', { token });
  },
  createProject(
    edgeUrl: string,
    token: string,
    input: {
      id?: string;
      name: string;
      mainFile?: string;
      compiler?: LatexCompiler;
      membersOnlyReplication?: boolean;
      tagIds?: string[];
    }
  ) {
    return apiJson<{ project: ProjectSummary }>(edgeUrl, '/api/projects', {
      method: 'POST',
      token,
      body: input,
    });
  },
  updateProject(
    edgeUrl: string,
    token: string,
    projectId: string,
    patch: {
      name?: string;
      mainFile?: string;
      compiler?: LatexCompiler;
      membersOnlyReplication?: boolean;
      archived?: boolean;
      trashed?: boolean;
    }
  ) {
    return apiJson<{ project: ProjectSummary }>(
      edgeUrl,
      `/api/projects/${encodeURIComponent(projectId)}`,
      {
        method: 'PATCH',
        token,
        body: patch,
      }
    );
  },
  deleteProject(edgeUrl: string, token: string, projectId: string) {
    return apiJson<{ deleted: boolean }>(
      edgeUrl,
      `/api/projects/${encodeURIComponent(projectId)}`,
      {
        method: 'DELETE',
        token,
      }
    );
  },
  leaveProject(edgeUrl: string, token: string, projectId: string) {
    return apiJson<{ left: boolean }>(
      edgeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/leave`,
      {
        method: 'DELETE',
        token,
      }
    );
  },
  getProjectToken(edgeUrl: string, token: string, projectId: string) {
    return apiJson<{ token: string; role: PeerRole }>(
      edgeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/token`,
      { method: 'POST', token }
    );
  },
  listMembers(edgeUrl: string, token: string, projectId: string) {
    return apiJson<{ members: ProjectMemberInfo[] }>(
      edgeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/members`,
      { token }
    );
  },
  inviteMemberByEmail(
    edgeUrl: string,
    token: string,
    projectId: string,
    email: string,
    role: 'EDITOR' | 'VIEWER'
  ) {
    return apiJson<{ member: ProjectMemberInfo }>(
      edgeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/members`,
      { method: 'POST', token, body: { email, role } }
    );
  },
  createProjectInvite(
    edgeUrl: string,
    token: string,
    projectId: string,
    role: 'EDITOR' | 'VIEWER'
  ) {
    return apiJson<{ invite: InviteRecord }>(
      edgeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/invites`,
      { method: 'POST', token, body: { role } }
    );
  },
  acceptProjectInvite(edgeUrl: string, token: string, code: string) {
    return apiJson<{ project: ProjectSummary }>(
      edgeUrl,
      `/api/projects/invites/${encodeURIComponent(code)}/accept`,
      { method: 'POST', token }
    );
  },
  updateMemberRole(
    edgeUrl: string,
    token: string,
    projectId: string,
    userId: string,
    role: 'EDITOR' | 'VIEWER'
  ) {
    return apiJson<{ ok: boolean }>(
      edgeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(userId)}`,
      { method: 'PATCH', token, body: { role } }
    );
  },
  revokeMember(edgeUrl: string, token: string, projectId: string, userId: string) {
    return apiJson<{ revoked: boolean }>(
      edgeUrl,
      `/api/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(userId)}`,
      { method: 'DELETE', token }
    );
  },
  createRegisterInvite(edgeUrl: string, token: string, maxUses: number = 10) {
    return apiJson<{ invite: InviteRecord }>(edgeUrl, '/api/admin/invites', {
      method: 'POST',
      token,
      body: { maxUses },
    });
  },
  listUsers(edgeUrl: string, token: string) {
    return apiJson<{ users: UserProfile[] }>(edgeUrl, '/api/admin/users', { token });
  },
  updateUserPermissions(
    edgeUrl: string,
    token: string,
    userId: string,
    patch: { canBeHost?: boolean; isAdmin?: boolean }
  ) {
    return apiJson<{ user: UserProfile }>(
      edgeUrl,
      `/api/admin/users/${encodeURIComponent(userId)}`,
      { method: 'PATCH', token, body: patch }
    );
  },
  provisionTunnel(edgeUrl: string, token: string, slug: string) {
    return apiJson<{
      tunnelId: string;
      tunnelName: string;
      hostname: string;
      publicUrl: string;
      tunnelToken: string;
    }>(edgeUrl, '/api/admin/provision-tunnel', {
      method: 'POST',
      token,
      body: { slug },
    });
  },
};
