import type { UiLocale } from './types.js';

export type ApiErrorCode =
  | 'AUTH_REQUIRED'
  | 'TOKEN_INVALID'
  | 'TOKEN_TYPE_FORBIDDEN'
  | 'TOKEN_REVOKED'
  | 'USER_NOT_FOUND'
  | 'INVALID_EMAIL'
  | 'PASSWORD_TOO_SHORT'
  | 'EMAIL_TAKEN'
  | 'MAX_USERS_REACHED'
  | 'INVITE_REQUIRED'
  | 'INVITE_INVALID'
  | 'INVITE_EXPIRED'
  | 'INVITE_EXHAUSTED'
  | 'INVALID_CREDENTIALS'
  | 'ADMIN_ONLY'
  | 'LAST_ADMIN_PROTECTED'
  | 'PROJECT_NAME_REQUIRED'
  | 'PROJECT_NOT_FOUND'
  | 'FORBIDDEN_PROJECT'
  | 'OWNER_ONLY'
  | 'MEMBER_NOT_FOUND'
  | 'CANNOT_DEMOTE_OWNER'
  | 'CANNOT_LEAVE_AS_OWNER'
  | 'HOST_NOT_AUTHORIZED'
  | 'NODE_OWNERSHIP_MISMATCH'
  | 'INVALID_PUBLIC_URL'
  | 'BLOB_TOO_LARGE'
  | 'ZIP_TOO_LARGE'
  | 'UNSAFE_MIME'
  | 'COMPILER_UNAVAILABLE'
  | 'INTERNAL_ERROR';

const MESSAGES: Record<ApiErrorCode, { es: string; en: string }> = {
  AUTH_REQUIRED: {
    es: 'Token de autenticación requerido',
    en: 'Authentication token required',
  },
  TOKEN_INVALID: {
    es: 'Token de autenticación inválido o expirado',
    en: 'Invalid or expired authentication token',
  },
  TOKEN_TYPE_FORBIDDEN: {
    es: 'Este tipo de token no tiene permiso para operar en este servicio',
    en: 'This token type is not permitted for this endpoint',
  },
  TOKEN_REVOKED: {
    es: 'Este token de nodo ha sido revocado',
    en: 'This node token has been revoked',
  },
  USER_NOT_FOUND: {
    es: 'Usuario no encontrado',
    en: 'User not found',
  },
  INVALID_EMAIL: {
    es: 'Correo electrónico inválido',
    en: 'Invalid email address',
  },
  PASSWORD_TOO_SHORT: {
    es: 'La contraseña debe tener al menos 8 caracteres',
    en: 'Password must be at least 8 characters long',
  },
  EMAIL_TAKEN: {
    es: 'Este correo ya está registrado',
    en: 'This email address is already registered',
  },
  MAX_USERS_REACHED: {
    es: 'Límite máximo de usuarios alcanzado',
    en: 'Maximum user limit reached',
  },
  INVITE_REQUIRED: {
    es: 'Se requiere código de invitación para registrarse',
    en: 'An invitation code is required to register',
  },
  INVITE_INVALID: {
    es: 'Código de invitación inválido',
    en: 'Invalid invitation code',
  },
  INVITE_EXPIRED: {
    es: 'Código de invitación expirado',
    en: 'Invitation code has expired',
  },
  INVITE_EXHAUSTED: {
    es: 'Código de invitación agotado',
    en: 'Invitation code has reached its usage limit',
  },
  INVALID_CREDENTIALS: {
    es: 'Credenciales inválidas',
    en: 'Invalid email or password',
  },
  ADMIN_ONLY: {
    es: 'Solo administradores pueden realizar esta acción',
    en: 'Administrator privileges required',
  },
  LAST_ADMIN_PROTECTED: {
    es: 'No puedes revocar el rol del único administrador activo',
    en: 'Cannot remove administrator privileges from the last active admin',
  },
  PROJECT_NAME_REQUIRED: {
    es: 'El nombre del proyecto es obligatorio',
    en: 'Project name is required',
  },
  PROJECT_NOT_FOUND: {
    es: 'Proyecto no encontrado',
    en: 'Project not found',
  },
  FORBIDDEN_PROJECT: {
    es: 'Sin permisos sobre este proyecto',
    en: 'You do not have permission to access this project',
  },
  OWNER_ONLY: {
    es: 'Solo el propietario del proyecto puede realizar esta acción',
    en: 'Only the project owner can perform this action',
  },
  MEMBER_NOT_FOUND: {
    es: 'Miembro o usuario no encontrado',
    en: 'Member or user not found',
  },
  CANNOT_DEMOTE_OWNER: {
    es: 'No se puede degradar ni expulsar al propietario',
    en: 'Cannot demote or remove the project owner',
  },
  CANNOT_LEAVE_AS_OWNER: {
    es: 'El propietario no puede abandonar su propio proyecto',
    en: 'The project owner cannot leave their own project',
  },
  HOST_NOT_AUTHORIZED: {
    es: 'Este usuario no está autorizado como nodo Host',
    en: 'This user is not authorized to run a Host node',
  },
  NODE_OWNERSHIP_MISMATCH: {
    es: 'Este nodeId pertenece a otro usuario registrado',
    en: 'This nodeId belongs to another registered user',
  },
  INVALID_PUBLIC_URL: {
    es: 'publicUrl debe comenzar con http:// o https://',
    en: 'publicUrl must start with http:// or https://',
  },
  BLOB_TOO_LARGE: {
    es: 'El archivo supera el tamaño máximo permitido (50 MiB)',
    en: 'File exceeds the maximum allowed size (50 MiB)',
  },
  ZIP_TOO_LARGE: {
    es: 'El archivo ZIP supera los límites de seguridad (máx. 100 MiB / 1000 archivos)',
    en: 'ZIP archive exceeds safety limits (max 100 MiB / 1000 files)',
  },
  UNSAFE_MIME: {
    es: 'Tipo MIME no permitido para visualización inline',
    en: 'MIME type not allowed for inline rendering',
  },
  COMPILER_UNAVAILABLE: {
    es: 'No hay ningún compilador LaTeX disponible en el pool',
    en: 'No LaTeX compiler is currently available in the pool',
  },
  INTERNAL_ERROR: {
    es: 'Error interno del servidor',
    en: 'Internal server error',
  },
};

export function resolveAcceptLocale(acceptLanguageHeader: string | undefined | null): UiLocale {
  if (!acceptLanguageHeader) return 'es';
  const norm = acceptLanguageHeader.trim().toLowerCase();
  if (norm.startsWith('en')) return 'en';
  return 'es';
}

export function localizeApiError(code: ApiErrorCode, locale: UiLocale = 'es', suffix?: string): string {
  const base = MESSAGES[code]?.[locale] ?? MESSAGES.INTERNAL_ERROR[locale];
  return suffix ? `${base} (${suffix})` : base;
}
