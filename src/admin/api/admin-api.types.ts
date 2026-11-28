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

/** Что сделали в записи истории. */
export type HistoryAction =
    | 'create'
    | 'update'
    | 'delete'
    | 'revert'
    | 'override_set'
    | 'override_delete'
    | 'admin_add'
    | 'admin_remove'
    | 'rollout_advance'
    | 'rollout_rollback'
    | 'policy_create'
    | 'policy_update'
    | 'policy_delete';

/** Одна запись истории: кто, когда и что изменил. */
export interface HistoryEntry {
    /** ID записи. По нему загружается следующая страница. */
    id: number;
    /** ID настройки. null для действий не с настройкой, например с админами. */
    config_id: number | null;
    /** scope.name настройки. null, как и config_id. */
    key: string | null;
    /** Что сделали. */
    action: HistoryAction;
    /** [extra] Для action = revert -- ID записи, значение из которой вернули. */
    reverted_from?: number | null;
    /** Изменённые поля до правки. null для create. */
    before: Record<string, unknown> | null;
    /** Изменённые поля после правки. null для delete. */
    after: Record<string, unknown> | null;
    /** Кто сделал. */
    actor: UserRef;
    /** Когда сделали. */
    created_at: string;
}

/** Параметры GET /admin/history. */
export interface HistoryFilter {
    /** Только записи этой настройки. Без него -- общая лента. */
    configId?: number;
    /** Записи старше этой. Для следующей страницы передаётся next_before_id. */
    beforeId?: number;
    /** Сколько записей вернуть, 1--100. По умолчанию 50. */
    limit?: number;
}

/** Страница истории, от новых записей к старым. */
export interface HistoryPage {
    /** Записи страницы. */
    items: HistoryEntry[];
    /** beforeId для следующей страницы. null -- записей больше нет. */
    next_before_id: number | null;
}

/**
 * Почему флаг у пользователя включён или выключен, в порядке проверки:
 * globally_disabled -- флаг выключен для всех, это сильнее всего остального;
 * excluded / included -- персональное исключение;
 * rollout / outside_rollout -- попал или не попал в процент.
 */
export type EvaluateReason =
    'globally_disabled' | 'excluded' | 'included' | 'rollout' | 'outside_rollout';

/** Ответ GET /admin/configs/{id}/evaluate: итог флага для одного пользователя. */
export interface EvaluateResult {
    /** Проверенный ID, десятичной строкой, как его передали. */
    user_id: string;
    /** Включён ли флаг у пользователя. */
    enabled: boolean;
    /** Почему флаг включён или выключен. */
    reason: EvaluateReason;
    /** Версия флага, по которой посчитан результат. */
    flag_version: number;
    /** revision всех настроек на момент проверки. Её можно сравнить с revision из GET /config. */
    config_revision: number;
    /** Бакет пользователя 0--9999. Только для rollout и outside_rollout, иначе null. */
    bucket: number | null;
    /** rollout_percent * 100. Пользователь в раскатке, если bucket < threshold. Иначе null. */
    threshold: number | null;
    /** Когда посчитан результат. */
    evaluated_at: string;
    /**
     * Всегда saved_configuration: проверяется последняя сохранённая версия флага.
     * Продукт применяет её в течение минуты.
     */
    source: 'saved_configuration';
}

/** Фильтры списка. Если поле не задано, фильтр не применяется. */
export interface ConfigsFilter {
    scope?: Scope;
    kind?: ConfigKind;
    /** Подстрока в ключе `scope.name` без учёта регистра. */
    q?: string;
}

export interface ItemsResponse<T> {
    items: T[];
}
