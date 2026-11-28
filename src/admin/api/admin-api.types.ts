export type ConfigValue =
    boolean | number | string | null | ConfigValue[] | { [key: string]: ConfigValue };

export type ConfigValueType = 'bool' | 'number' | 'string' | 'array' | 'json';

export interface AdminUser {
    user_id: number;
    email: string;
}

export interface ConfigDraft {
    name: string;
    scope: string;
    kind: 'config' | 'flag';
    value_type: ConfigValueType;
    value: ConfigValue;
    rollout_percent: number | null;
    client_visible: boolean;
    description: string;
}

/** Поля ответа Config, которые нужны списку настроек. */
export interface ConfigListItem extends Omit<ConfigDraft, 'name'> {
    key: string;
    updated_at: string;
    updated_by: AdminUser;
}
