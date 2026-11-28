import type { AdminUser, ConfigListItem } from './admin-api.types.js';

export const mockAdmin: AdminUser = { user_id: 1, email: 'admin@swipes.ru' };
export const mockScopes = ['frontend', 'gateway', 'auth', 'profile', 'matching', 'chat'];

const updatedAt = new Date().toISOString();

export const mockConfigs: readonly ConfigListItem[] = [
    {
        key: 'profile.photo_upload_policy',
        scope: 'profile',
        kind: 'config',
        value_type: 'json',
        value: {
            max_file_size_mb: 5,
            allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'],
        },
        rollout_percent: null,
        client_visible: true,
        description: 'Лимит размера и разрешённые форматы фотографий профиля',
        updated_at: updatedAt,
        updated_by: mockAdmin,
    },
    {
        key: 'matching.timepad_enabled',
        scope: 'matching',
        kind: 'flag',
        value_type: 'bool',
        value: true,
        rollout_percent: 10,
        client_visible: true,
        description: 'Создание нового подбора мест через Timepad',
        updated_at: updatedAt,
        updated_by: mockAdmin,
    },
];
