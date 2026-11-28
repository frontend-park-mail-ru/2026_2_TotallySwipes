// Типы админского API OnlineConf. Даты приходят строками RFC 3339 в UTC.

export type Scope = 'frontend' | 'gateway' | 'auth' | 'profile' | 'matching' | 'chat';

export type ConfigKind = 'flag' | 'config';

/** У флага тип `bool`. Тип `json` обозначает объект. */
export type ValueType = 'bool' | 'number' | 'string' | 'array' | 'json';

export type ConfigValue = boolean | number | string | unknown[] | Record<string, unknown>;

export interface UserRef {
    user_id: number;
    email: string;
}

export interface ScopeInfo {
    scope: Scope;
    title: string;
}

/** Ограничения чисел. `null` или отсутствие `min`/`max` снимает соответствующую границу. */
export interface NumberConstraints {
    min?: number | null;
    max?: number | null;
    integer?: boolean;
}

/** Состояние раскатки по регламенту. */
export interface RolloutState {
    policy_id: number;
    policy_name: string;
    stages: number[];
    /** Индекс в `stages`. Значение `null` означает, что раскатка ещё не началась. */
    stage_index: number | null;
    /** На последней ступени равно `null`. */
    next_percent: number | null;
    /** Когда можно подтвердить следующую ступень. */
    next_available_at: string | null;
    ready_for_approval: boolean;
}

/** Строка списка настроек. */
export interface Config {
    id: number;
    scope: Scope;
    name: string;
    /** Ключ `scope.name` формирует сервер. */
    key: string;
    kind: ConfigKind;
    value_type: ValueType;
    /** Глобальное `false` имеет приоритет над персональными исключениями. */
    value: ConfigValue;
    /** Целое число от 0 до 100 для флага. Для конфига равно `null`. */
    rollout_percent: number | null;
    constraints: NumberConstraints | null;
    rollout_policy_id: number | null;
    rollout: RolloutState | null;
    /** Включает настройку в продуктовый `GET /api/v1/config`. */
    client_visible: boolean;
    description: string;
    /** `PUT` и `DELETE` проверяют версию, чтобы защитить запись от параллельных правок. */
    version: number;
    overrides_count: number;
    created_at: string;
    updated_at: string;
    updated_by: UserRef;
}

/** Персональное правило для одного пользователя. */
export interface Override {
    user_id: number;
    email: string;
    /** Принудительное решение для этого пользователя. */
    enabled: boolean;
    created_at: string;
    created_by: UserRef;
}

/** Пользователя задают одним из полей `user_id` и `email`. */
export interface OverrideUpsert {
    user_id?: number;
    email?: string;
    enabled: boolean;
}

/** Карточка настройки. Для конфига список исключений пуст. */
export interface ConfigDetails extends Config {
    overrides: Override[];
}

/** Данные для создания настройки. */
export interface ConfigCreate {
    scope: Scope;
    /** До 64 символов из набора `[a-z0-9_]`. */
    name: string;
    kind: ConfigKind;
    value_type: ValueType;
    value: ConfigValue;
    /** Обязателен у флага. Для конфига можно передать `null` или опустить поле. */
    rollout_percent?: number | null;
    constraints?: NumberConstraints | null;
    /** Задаётся только для флага. */
    rollout_policy_id?: number | null;
    /** По умолчанию `false`. */
    client_visible?: boolean;
    /** До 1000 символов. По умолчанию пустая строка. */
    description?: string;
}

/** Данные для изменения настройки. `scope`, `name`, `kind` и `value_type` заданы при создании. */
export interface ConfigUpdate {
    value: ConfigValue;
    rollout_percent?: number | null;
    constraints?: NumberConstraints | null;
    rollout_policy_id?: number | null;
    client_visible: boolean;
    description: string;
    /** Версия из последнего `GET`. При несовпадении API вернёт `VERSION_CONFLICT`. */
    version: number;
}

export interface ConfigsFilter {
    scope?: Scope;
    kind?: ConfigKind;
    /** Подстрока в ключе `scope.name` без учёта регистра. */
    q?: string;
}

export interface ItemsResponse<T> {
    items: T[];
}
