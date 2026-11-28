// Типы админского API OnlineConf.
// Даты приходят строкой в RFC3339 (UTC), например '2026-11-28T12:30:00Z'.

/** Область, к которой относится настройка. */
export type Scope = 'frontend' | 'gateway' | 'auth' | 'profile' | 'matching' | 'chat';

/** flag -- переключатель с раскаткой и исключениями, config -- просто значение. */
export type ConfigKind = 'flag' | 'config';

/** Тип значения. У флага всегда bool, json -- это JSON-объект. */
export type ValueType = 'bool' | 'number' | 'string' | 'array' | 'json';

/** Значение настройки. Какое именно, определяет value_type. */
export type ConfigValue = boolean | number | string | unknown[] | Record<string, unknown>;

/** Ссылка на пользователя: кто вошёл в админку, кто изменил запись или добавил исключение. */
export interface UserRef {
    /** ID пользователя в продукте. */
    user_id: number;
    /** Email пользователя. */
    email: string;
}

/** Администратор: пользователь продукта с доступом к админке. */
export interface Admin {
    /** ID пользователя в продукте. */
    user_id: number;
    /** Email пользователя. */
    email: string;
    /** Кто выдал доступ. null -- первый администратор, его назначили скриптом. */
    granted_by: UserRef | null;
    /** Когда выдан доступ. */
    created_at: string;
}

/** Scope с названием для интерфейса. */
export interface ScopeInfo {
    /** Код scope, который уходит в API. */
    scope: Scope;
    /** Название для интерфейса. */
    title: string;
}

/** Ограничения для value_type = number. */
export interface NumberConstraints {
    /** Минимальное значение. null или нет поля -- без нижней границы. */
    min?: number | null;
    /** Максимальное значение. null или нет поля -- без верхней границы. */
    max?: number | null;
    /** true -- допускаются только целые числа. По умолчанию false. */
    integer?: boolean;
}

/** Раскатка по регламенту. */
export interface RolloutState {
    /** ID регламента. */
    policy_id: number;
    /** Название регламента. */
    policy_name: string;
    /** Проценты ступеней по порядку, например [1, 10, 25, 50, 100]. */
    stages: number[];
    /** Индекс текущей ступени в stages. null -- раскатка ещё не начиналась. */
    stage_index: number | null;
    /** Процент следующей ступени. null -- уже 100%. */
    next_percent: number | null;
    /** Время, после которого можно подтвердить следующую ступень. */
    next_available_at: string | null;
    /** Пауза прошла, следующую ступень можно подтверждать. */
    ready_for_approval: boolean;
}

/** Строка списка настроек. */
export interface Config {
    /** ID записи. По нему открывается карточка. */
    id: number;
    /** Область, к которой относится настройка. */
    scope: Scope;
    /** Имя внутри scope: латиница в нижнем регистре, цифры и _, до 64 символов. */
    name: string;
    /** scope.name, только для чтения. */
    key: string;
    /** Флаг или конфиг. */
    kind: ConfigKind;
    /** Тип значения. У флага всегда bool. */
    value_type: ValueType;
    /** Значение. У флага value = false выключает его для всех, исключения тоже не действуют. */
    value: ConfigValue;
    /** Процент пользователей 0--100. У config всегда null. */
    rollout_percent: number | null;
    /** Ограничения для числа. null -- ограничений нет. */
    constraints: NumberConstraints | null;
    /** ID привязанного регламента раскатки. null -- регламента нет. */
    rollout_policy_id: number | null;
    /** Состояние раскатки по регламенту. null -- регламент не привязан. */
    rollout: RolloutState | null;
    /** Попадает ли настройка в продуктовый GET /api/v1/config. */
    client_visible: boolean;
    /** Описание для админов, до 1000 символов. */
    description: string;
    /** Передаётся в PUT и DELETE, чтобы не затереть чужую правку. */
    version: number;
    /** Сколько персональных исключений у флага. У config 0. */
    overrides_count: number;
    /** Когда запись создана. */
    created_at: string;
    /** Когда запись последний раз изменили. */
    updated_at: string;
    /** Кто последним изменил запись. */
    updated_by: UserRef;
}

/** Персональное правило для одного пользователя. */
export interface Override {
    /** ID пользователя, к которому относится правило. */
    user_id: number;
    /** Email этого пользователя. */
    email: string;
    /** true -- флаг у пользователя включён принудительно, false -- выключен. */
    enabled: boolean;
    /** Когда правило добавлено. */
    created_at: string;
    /** Кто добавил правило. */
    created_by: UserRef;
}

/**
 * Тело POST /admin/configs/{id}/overrides. Пользователь задаётся ровно одним полем:
 * user_id или email. Повторный вызов для того же пользователя меняет enabled.
 */
export interface OverrideUpsert {
    /** ID пользователя. Не передаётся, если задан email. */
    user_id?: number;
    /** Email пользователя. Не передаётся, если задан user_id. */
    email?: string;
    /** true -- включить флаг пользователю принудительно, false -- выключить. */
    enabled: boolean;
}

/** Карточка настройки. */
export interface ConfigDetails extends Config {
    /** Персональные исключения. У config список пустой. */
    overrides: Override[];
}

/** Тело POST /admin/configs: новая настройка. */
export interface ConfigCreate {
    /** Область, к которой относится настройка. */
    scope: Scope;
    /** Имя внутри scope: латиница в нижнем регистре, цифры и _, до 64 символов. */
    name: string;
    /** Флаг или конфиг. */
    kind: ConfigKind;
    /** Тип значения. У флага обязательно bool. */
    value_type: ValueType;
    /** Начальное значение, должно подходить под value_type. */
    value: ConfigValue;
    /** Процент пользователей 0--100. Обязателен у флага, у config не передаётся или null. */
    rollout_percent?: number | null;
    /** Ограничения для числа. */
    constraints?: NumberConstraints | null;
    /** ID регламента раскатки, только у флага. */
    rollout_policy_id?: number | null;
    /** Отдавать ли настройку в продуктовый GET /api/v1/config. По умолчанию false. */
    client_visible?: boolean;
    /** Описание для админов, до 1000 символов. По умолчанию пустая строка. */
    description?: string;
}

/** Тело PUT /admin/configs/{id}. scope, name, kind и value_type изменить нельзя. */
export interface ConfigUpdate {
    /** Новое значение, должно подходить под value_type записи. */
    value: ConfigValue;
    /** Процент пользователей 0--100, только у флага. */
    rollout_percent?: number | null;
    /** Ограничения для числа. */
    constraints?: NumberConstraints | null;
    /**
     * ID регламента раскатки, только у флага. При привязке процент округляется вниз
     * до ближайшей ступени или до 0. Пока регламент привязан, поднять процент через PUT нельзя:
     * только через rollout/advance.
     */
    rollout_policy_id?: number | null;
    /** Отдавать ли настройку в продуктовый GET /api/v1/config. */
    client_visible: boolean;
    /** Описание для админов, до 1000 символов. */
    description: string;
    /** version из последнего GET. Если запись уже изменили, сервер ответит 409 VERSION_CONFLICT. */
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
    /** Для action = revert -- ID записи, значение из которой вернули. */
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

/** Тело POST и PUT /admin/rollout-policies: регламент раскатки. */
export interface RolloutPolicyInput {
    /** Название, 1--100 символов. */
    name: string;
    /** Проценты ступеней: 2--20 чисел от 1 до 100, строго по возрастанию, последняя -- 100. */
    stages: number[];
    /** Минимальная пауза между ступенями в секундах, от 0. */
    min_interval_seconds: number;
    /** true -- переход на следующую ступень только по подтверждению админа. */
    requires_approval: boolean;
}

/** Регламент раскатки. */
export interface RolloutPolicy extends RolloutPolicyInput {
    /** ID регламента. Его указывают в rollout_policy_id у флага. */
    id: number;
    /** Сколько флагов привязано к регламенту. Пока не 0, удалить регламент нельзя. */
    flags_count: number;
}

/** Фильтры списка. Если поле не задано, фильтр не применяется. */
export interface ConfigsFilter {
    /** Только записи этого scope. */
    scope?: Scope;
    /** Только флаги или только конфиги. */
    kind?: ConfigKind;
    /** Подстрока в ключе scope.name, регистр не учитывается. */
    q?: string;
}

/** Обёртка, в которой API возвращает списки. */
export interface ItemsResponse<T> {
    /** Элементы списка. */
    items: T[];
}
