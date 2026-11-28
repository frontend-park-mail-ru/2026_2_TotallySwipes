import type { MockHandler, MockResponse, MockRoute } from '../../api/mocks.js';
import type { ClientConfig } from '../../api/api.types.js';
import type {
    Admin,
    Config,
    ConfigCreate,
    ConfigDetails,
    ConfigKind,
    ConfigUpdate,
    ConfigValue,
    EvaluateReason,
    EvaluateResult,
    HistoryAction,
    HistoryEntry,
    NumberConstraints,
    Override,
    OverrideUpsert,
    RolloutPolicy,
    RolloutPolicyInput,
    RolloutState,
    Scope,
    ScopeInfo,
    UserRef,
    ValueType,
} from './admin-api.types.js';

// Моки админского API OnlineConf. Записи хранятся в localStorage, поэтому правки переживают F5.
// Вернуть исходные данные: localStorage.removeItem('mock-admin-store').

const FORBIDDEN_KEY = 'mock-admin-forbidden';
const STORE_KEY = 'mock-admin-store';

// user_id совпадает с мок-аккаунтом продукта, чтобы исключение для себя было видно в продукте.
const ADMIN: UserRef = { user_id: 1, email: 'admin@swipes.ru' };

const SCOPES: ScopeInfo[] = [
    { scope: 'frontend', title: 'Продуктовый фронт' },
    { scope: 'gateway', title: 'Gateway' },
    { scope: 'auth', title: 'Auth' },
    { scope: 'profile', title: 'Profile' },
    { scope: 'matching', title: 'Matching' },
    { scope: 'chat', title: 'Chat' },
];

const KINDS: ConfigKind[] = ['flag', 'config'];
const VALUE_TYPES: ValueType[] = ['bool', 'number', 'string', 'array', 'json'];

const NAME_PATTERN = /^[a-z0-9_]{1,64}$/;
const MAX_STRING_LENGTH = 4096;
const MAX_DESCRIPTION_LENGTH = 1000;
const PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_OVERRIDES = 10_000;

// Пользователи продукта, которых можно добавить в исключения. Остальные получат 404 USER_NOT_FOUND.
const USERS: UserRef[] = [
    ADMIN,
    { user_id: 104, email: 'tester@swipes.ru' },
    { user_id: 230, email: 'no-timepad@swipes.ru' },
    { user_id: 311, email: 'anna@swipes.ru' },
    { user_id: 412, email: 'boris@swipes.ru' },
    { user_id: 7, email: 'egor@swipes.ru' },
];

/** Всё, что моки хранят в localStorage. */
interface MockStore {
    /** Номер версии данных. Растёт при каждой записи, его отдаёт GET /config. */
    revision: number;
    /** Настройки без исключений, как строки списка. */
    configs: Config[];
    /** Исключения по id настройки, как отдельная таблица на бэкенде. */
    overrides: Record<number, Override[]>;
    /** История изменений, от старых записей к новым. */
    history: HistoryEntry[];
    /** Регламенты раскатки. flags_count не хранится, а считается по флагам. */
    policies: Omit<RolloutPolicy, 'flags_count'>[];
    /** Когда у флага последний раз менялась ступень, по id флага. От этого момента считается пауза. */
    stage_changed_at: Record<number, string>;
    /** Администраторы. Права в моках проверяются по этому списку. */
    admins: Admin[];
}

const INITIAL_ADMINS: Admin[] = [
    { ...ADMIN, granted_by: null, created_at: '2026-11-28T10:00:00Z' },
];

const INITIAL_POLICIES: MockStore['policies'] = [
    {
        id: 1,
        name: 'Стандарт',
        stages: [1, 10, 25, 50, 100],
        min_interval_seconds: 60,
        requires_approval: true,
    },
    {
        id: 2,
        name: 'Осторожно',
        stages: [1, 5, 10, 20, 50, 100],
        min_interval_seconds: 600,
        requires_approval: true,
    },
];

const INITIAL_STORE: MockStore = {
    revision: 1,
    policies: INITIAL_POLICIES,
    stage_changed_at: {},
    admins: INITIAL_ADMINS,
    configs: [
        {
            id: 12,
            scope: 'matching',
            name: 'timepad_enabled',
            key: 'matching.timepad_enabled',
            kind: 'flag',
            value_type: 'bool',
            value: true,
            rollout_percent: 10,
            constraints: null,
            rollout_policy_id: null,
            rollout: null,
            client_visible: true,
            description:
                'Подбор мест для свидания через Timepad. Кнопка на фронте и создание подбора на бэке.',
            version: 3,
            overrides_count: 2,
            created_at: '2026-11-28T10:40:00Z',
            updated_at: '2026-11-28T12:30:00Z',
            updated_by: ADMIN,
        },
        {
            id: 14,
            scope: 'profile',
            name: 'photo_upload_policy',
            key: 'profile.photo_upload_policy',
            kind: 'config',
            value_type: 'json',
            value: {
                max_file_size_mb: 5,
                allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp'],
            },
            rollout_percent: null,
            constraints: null,
            rollout_policy_id: null,
            rollout: null,
            client_visible: true,
            description: 'Допустимые форматы и размер фото',
            version: 1,
            overrides_count: 0,
            created_at: '2026-11-28T10:40:00Z',
            updated_at: '2026-11-28T10:40:00Z',
            updated_by: ADMIN,
        },
    ],
    overrides: {
        12: [
            {
                user_id: 104,
                email: 'tester@swipes.ru',
                enabled: true,
                created_at: '2026-11-28T12:35:00Z',
                created_by: ADMIN,
            },
            {
                user_id: 230,
                email: 'no-timepad@swipes.ru',
                enabled: false,
                created_at: '2026-11-28T12:36:00Z',
                created_by: ADMIN,
            },
        ],
    },
    history: [
        {
            id: 901,
            config_id: 12,
            key: 'matching.timepad_enabled',
            action: 'update',
            before: { rollout_percent: 100 },
            after: { rollout_percent: 10 },
            actor: ADMIN,
            created_at: '2026-11-28T12:30:00Z',
        },
        {
            id: 902,
            config_id: 12,
            key: 'matching.timepad_enabled',
            action: 'override_set',
            before: null,
            after: { user_id: 104, email: 'tester@swipes.ru', enabled: true },
            actor: ADMIN,
            created_at: '2026-11-28T12:35:00Z',
        },
        {
            id: 903,
            config_id: 12,
            key: 'matching.timepad_enabled',
            action: 'override_set',
            before: null,
            after: { user_id: 230, email: 'no-timepad@swipes.ru', enabled: false },
            actor: ADMIN,
            created_at: '2026-11-28T12:36:00Z',
        },
    ],
};

/**
 * Читает данные моков из localStorage. Если там пусто, берёт копию INITIAL_STORE.
 * В данных, сохранённых старой версией моков, может не быть новых полей: им даются начальные значения.
 *
 * @returns {MockStore}
 */
function loadStore(): MockStore {
    const saved = localStorage.getItem(STORE_KEY);
    return saved
        ? {
              revision: 0,
              history: [],
              policies: structuredClone(INITIAL_POLICIES),
              stage_changed_at: {},
              admins: structuredClone(INITIAL_ADMINS),
              ...JSON.parse(saved),
          }
        : structuredClone(INITIAL_STORE);
}

let store = loadStore();

/**
 * Сохраняет данные моков и повышает revision, как бэкенд при любой правке.
 */
function saveStore() {
    store.revision = (store.revision ?? 0) + 1;
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
}

const toIso = (date: Date) => date.toISOString().replace(/\.\d{3}Z$/, 'Z');
const now = () => toIso(new Date(Date.now()));

/**
 * Добавляет запись в историю. На бэкенде это делается в той же транзакции, что и правка.
 *
 * @param {Config|null} config - Настройка, которую изменили. null для регламентов.
 * @param {HistoryAction} action
 * @param {Object|null} before - Изменённые поля до правки.
 * @param {Object|null} after - Изменённые поля после правки.
 * @param {number} [revertedFrom] - Для action = revert: ID записи, значение из которой вернули.
 */
function addHistory(
    config: Config | null,
    action: HistoryAction,
    before: Record<string, unknown> | null,
    after: Record<string, unknown> | null,
    revertedFrom?: number,
) {
    store.history.push({
        id: Math.max(0, ...store.history.map((entry) => entry.id)) + 1,
        config_id: config?.id ?? null,
        key: config?.key ?? null,
        action,
        ...(revertedFrom === undefined ? {} : { reverted_from: revertedFrom }),
        before,
        after,
        actor: ADMIN,
        created_at: now(),
    });
}

// Поля, которые меняет PUT. Только они попадают в before и after записи update.
const UPDATABLE_FIELDS = [
    'value',
    'rollout_percent',
    'rollout_policy_id',
    'constraints',
    'client_visible',
    'description',
] as const;

/**
 * @param {number|null} id
 * @returns {Object|undefined} Регламент из хранилища или undefined, если id нет.
 */
function policyById(id: number | null) {
    return store.policies.find((policy) => policy.id === id);
}

/**
 * @param {number} percent
 * @param {number[]} stages - Ступени регламента по возрастанию.
 * @returns {number} Наибольшая ступень не выше процента или 0.
 */
function roundDownToStage(percent: number, stages: number[]): number {
    return stages.filter((stage) => stage <= percent).at(-1) ?? 0;
}

/**
 * @param {number} percent
 * @param {number[]} stages - Ступени регламента по возрастанию.
 * @returns {number|null} Первая ступень выше процента или null, если выше нет.
 */
function nextStage(percent: number, stages: number[]): number | null {
    return stages.find((stage) => stage > percent) ?? null;
}

/**
 * Состояние раскатки флага. Считается при каждом чтении, потому что ready_for_approval
 * зависит от текущего времени.
 *
 * @param {Config} config
 * @returns {RolloutState|null} null, если регламент не привязан.
 */
function rolloutState(config: Config): RolloutState | null {
    const policy = policyById(config.rollout_policy_id);
    if (!policy) {
        return null;
    }

    const percent = config.rollout_percent ?? 0;
    const stageIndex = policy.stages.filter((stage) => stage <= percent).length - 1;
    const nextPercent = nextStage(percent, policy.stages);
    const changedAt = Date.parse(store.stage_changed_at[config.id] ?? config.updated_at);
    const availableAt = changedAt + policy.min_interval_seconds * 1000;

    return {
        policy_id: policy.id,
        policy_name: policy.name,
        stages: policy.stages,
        stage_index: stageIndex === -1 ? null : stageIndex,
        next_percent: nextPercent,
        next_available_at: nextPercent === null ? null : toIso(new Date(availableAt)),
        ready_for_approval: nextPercent !== null && Date.now() >= availableAt,
    };
}

/**
 * Настройка в том виде, в каком её отдаёт API: с посчитанным rollout.
 *
 * @param {Config} config
 * @returns {Config}
 */
const withRollout = (config: Config): Config => ({ ...config, rollout: rolloutState(config) });

/**
 * Проверяет rollout_policy_id из тела запроса.
 *
 * @param {ConfigKind} kind
 * @param {*} policyId
 * @returns {string|null} Текст ошибки или null.
 */
function policyIdError(kind: ConfigKind, policyId: unknown): string | null {
    if (policyId === undefined || policyId === null) {
        return null;
    }
    if (kind !== 'flag') {
        return 'Регламент можно привязать только к флагу';
    }

    return policyById(policyId as number) ? null : 'Регламент не найден';
}

/**
 * Поля настройки, которые меняет PUT, в виде объекта для истории.
 *
 * @param {Config} config
 * @returns {Object}
 */
function updatableFields(config: Config): Record<string, unknown> {
    return Object.fromEntries(UPDATABLE_FIELDS.map((field) => [field, config[field]]));
}

/**
 * Оставляет в before и after только поля, которые изменились.
 *
 * @param {Object} before
 * @param {Object} after
 * @returns {{before: Object, after: Object}}
 */
function changedFields(before: Record<string, unknown>, after: Record<string, unknown>) {
    const changed = Object.keys(after).filter(
        (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]),
    );

    return {
        before: Object.fromEntries(changed.map((field) => [field, before[field]])),
        after: Object.fromEntries(changed.map((field) => [field, after[field]])),
    };
}

/**
 * Исключение в виде объекта для истории.
 *
 * @param {Override} override
 * @returns {Object}
 */
const overrideFields = ({ user_id, email, enabled }: Override) => ({ user_id, email, enabled });

/**
 * Ответ с ошибкой в формате API.
 *
 * @param {number} status
 * @param {string} code
 * @param {string} message
 * @param {Object<string, string>} [fields] - Ошибки отдельных полей.
 * @returns {MockResponse}
 */
function error(
    status: number,
    code: string,
    message: string,
    fields?: Record<string, string>,
): MockResponse {
    return { status, body: { error: { code, message, fields } } };
}

const notFound = () => error(404, 'NOT_FOUND', 'Настройка не найдена');
const versionConflict = () =>
    error(409, 'VERSION_CONFLICT', 'Настройку уже изменили, обновите страницу');
const validationError = (fields: Record<string, string>) =>
    error(400, 'VALIDATION_ERROR', 'Некорректные данные', fields);

/**
 * Есть ли у текущего пользователя права. Доступ отзывается сразу: если админ удалил
 * себя из списка, следующий запрос получит 403.
 *
 * @returns {boolean}
 */
const isForbidden = () =>
    localStorage.getItem(FORBIDDEN_KEY) === '1' ||
    !store.admins.some((admin) => admin.user_id === ADMIN.user_id);
const forbidden = () => error(403, 'FORBIDDEN', 'Нет доступа к админке');

/**
 * Добавляет к обработчику проверку прав. Ответ 401 без сессии отдаёт checkAccess из mocks.ts.
 * Чтобы проверить экран «Нет доступа», выполните в консоли
 * localStorage.setItem('mock-admin-forbidden', '1').
 *
 * @param {MockHandler} handler - Обработчик, который вызывается при наличии прав.
 * @returns {MockRoute}
 */
function adminOnly(handler: MockHandler): MockRoute {
    return function (url, request) {
        // Перечитываем хранилище: правку могла сделать другая вкладка админки.
        store = loadStore();
        if (isForbidden()) return forbidden();
        return handler(url, request);
    };
}

/**
 * Находит настройку по id из адреса. id стоит сразу после /configs/, поэтому функция
 * работает и для /configs/12, и для /configs/12/overrides/104.
 *
 * @param {URL} url - Адрес вида /api/v1/admin/configs/12...
 * @returns {Config|undefined}
 */
function findConfig(url: URL): Config | undefined {
    const segments = url.pathname.split('/');
    const id = Number(segments[segments.indexOf('configs') + 1]);
    return store.configs.find((config) => config.id === id);
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Проверяет число по ограничениям.
 *
 * @param {number} value
 * @param {NumberConstraints|null} constraints
 * @returns {string|null} Текст ошибки или null, если число подходит.
 */
function numberError(value: number, constraints: NumberConstraints | null): string | null {
    const { min, max, integer } = constraints ?? {};
    const hasMin = min !== undefined && min !== null;
    const hasMax = max !== undefined && max !== null;

    const fits =
        (!integer || Number.isInteger(value)) &&
        (!hasMin || value >= min) &&
        (!hasMax || value <= max);
    if (fits) {
        return null;
    }

    let range = '';
    if (hasMin && hasMax) {
        range = ` от ${min} до ${max}`;
    } else if (hasMin) {
        range = ` не меньше ${min}`;
    } else if (hasMax) {
        range = ` не больше ${max}`;
    }

    return `Значение должно быть ${integer ? 'целым числом' : 'числом'}${range}`;
}

/**
 * Проверяет, что значение подходит под тип. Для числа учитывает ограничения.
 *
 * @param {ValueType} valueType
 * @param {*} value
 * @param {NumberConstraints|null} constraints
 * @returns {string|null} Текст ошибки или null, если значение подходит.
 */
function valueError(
    valueType: ValueType,
    value: unknown,
    constraints: NumberConstraints | null,
): string | null {
    switch (valueType) {
        case 'bool':
            return typeof value === 'boolean' ? null : 'Значение должно быть true или false';
        case 'number':
            if (typeof value !== 'number' || !Number.isFinite(value)) {
                return 'Значение должно быть числом';
            }
            return numberError(value, constraints);
        case 'string':
            if (typeof value !== 'string') {
                return 'Значение должно быть строкой';
            }
            return value.length <= MAX_STRING_LENGTH
                ? null
                : `Строка должна быть не длиннее ${MAX_STRING_LENGTH} символов`;
        case 'array':
            return Array.isArray(value) ? null : 'Значение должно быть JSON-массивом';
        case 'json':
            return isPlainObject(value) ? null : 'Значение должно быть JSON-объектом';
    }
}

/**
 * Проверяет структуру profile.photo_upload_policy. Этот ключ читает продукт,
 * поэтому сервер проверяет не только то, что это объект, но и его поля.
 *
 * @param {Object} value
 * @returns {string|null} Текст ошибки или null, если структура подходит.
 */
function photoPolicyError(value: Record<string, unknown>): string | null {
    const size = value.max_file_size_mb;
    if (typeof size !== 'number' || !Number.isInteger(size) || size < 1 || size > 10) {
        return 'max_file_size_mb: целое число от 1 до 10';
    }

    const types = value.allowed_mime_types;
    const typesFit =
        Array.isArray(types) &&
        types.length > 0 &&
        types.every((type) => PHOTO_MIME_TYPES.includes(type));
    if (!typesFit) {
        return `allowed_mime_types: поддерживаются только ${PHOTO_MIME_TYPES.join(', ')}`;
    }

    return null;
}

/**
 * Проверяет значение вместе с правилами конкретного ключа.
 *
 * @param {string} key - scope.name.
 * @param {ValueType} valueType
 * @param {*} value
 * @param {NumberConstraints|null} constraints
 * @returns {string|null}
 */
function fullValueError(
    key: string,
    valueType: ValueType,
    value: unknown,
    constraints: NumberConstraints | null,
): string | null {
    const typeError = valueError(valueType, value, constraints);
    if (typeError) {
        return typeError;
    }

    if (key === 'profile.photo_upload_policy') {
        return photoPolicyError(value as Record<string, unknown>);
    }

    return null;
}

/**
 * У флага процент обязателен и лежит в 0--100, у конфига процента нет.
 *
 * @param {ConfigKind} kind
 * @param {*} percent
 * @returns {string|null}
 */
function rolloutError(kind: ConfigKind, percent: unknown): string | null {
    if (kind === 'config') {
        return percent === undefined || percent === null ? null : 'У конфига нет процента раскатки';
    }

    const fits =
        typeof percent === 'number' && Number.isInteger(percent) && percent >= 0 && percent <= 100;
    return fits ? null : 'Процент должен быть целым числом от 0 до 100';
}

/**
 * @param {*} description
 * @returns {string|null}
 */
function descriptionError(description: unknown): string | null {
    if (description === undefined) {
        return null;
    }

    return typeof description === 'string' && description.length <= MAX_DESCRIPTION_LENGTH
        ? null
        : `Описание должно быть не длиннее ${MAX_DESCRIPTION_LENGTH} символов`;
}

/**
 * Проверяет тело POST /admin/configs по правилам из YAML.
 *
 * @param {ConfigCreate} data
 * @returns {Object<string, string>} Ошибки по полям. Пустой объект -- ошибок нет.
 */
function validateCreate(data: ConfigCreate): Record<string, string> {
    const fields: Record<string, string> = {};

    if (!SCOPES.some((item) => item.scope === data.scope)) {
        fields.scope = 'Неизвестный scope';
    }
    if (typeof data.name !== 'string' || !NAME_PATTERN.test(data.name)) {
        fields.name = 'Только латиница в нижнем регистре, цифры и _, до 64 символов';
    }
    if (!KINDS.includes(data.kind)) {
        fields.kind = 'Тип записи -- flag или config';
    }
    if (!VALUE_TYPES.includes(data.value_type)) {
        fields.value_type = 'Неизвестный тип значения';
    } else if (data.kind === 'flag' && data.value_type !== 'bool') {
        fields.value_type = 'У флага тип значения только bool';
    }

    if (!fields.value_type) {
        const key = `${data.scope}.${data.name}`;
        const message = fullValueError(key, data.value_type, data.value, data.constraints ?? null);
        if (message) {
            fields.value = message;
        }
    }

    if (!fields.kind) {
        const message = rolloutError(data.kind, data.rollout_percent);
        if (message) {
            fields.rollout_percent = message;
        }
    }

    const description = descriptionError(data.description);
    if (description) {
        fields.description = description;
    }

    const policy = policyIdError(data.kind, data.rollout_policy_id);
    if (policy) {
        fields.rollout_policy_id = policy;
    }

    return fields;
}

/**
 * Проверяет тело PUT /admin/configs/{id}. Тип значения и kind берутся из сохранённой записи.
 *
 * @param {Config} config - Сохранённая запись.
 * @param {ConfigUpdate} data
 * @returns {Object<string, string>} Ошибки по полям. Пустой объект -- ошибок нет.
 */
function validateUpdate(config: Config, data: ConfigUpdate): Record<string, string> {
    const fields: Record<string, string> = {};
    const constraints = data.constraints === undefined ? config.constraints : data.constraints;
    const percent =
        data.rollout_percent === undefined ? config.rollout_percent : data.rollout_percent;

    const value = fullValueError(config.key, config.value_type, data.value, constraints);
    if (value) {
        fields.value = value;
    }

    const rollout = rolloutError(config.kind, percent);
    if (rollout) {
        fields.rollout_percent = rollout;
    }

    if (typeof data.client_visible !== 'boolean') {
        fields.client_visible = 'Нужно true или false';
    }

    const description = descriptionError(data.description ?? '');
    if (description) {
        fields.description = description;
    }

    if (typeof data.version !== 'number') {
        fields.version = 'Нужна версия из последнего GET';
    }

    const policy = policyIdError(config.kind, data.rollout_policy_id);
    if (policy) {
        fields.rollout_policy_id = policy;
    }

    return fields;
}

/**
 * GET /admin/configs: фильтрует по scope и kind, ищет подстроку q в ключе без учёта регистра,
 * сортирует по ключу. Так же работает бэкенд.
 *
 * @param {URL} url
 * @returns {MockResponse}
 */
function listConfigs(url: URL): MockResponse {
    const scope = url.searchParams.get('scope') as Scope | null;
    const kind = url.searchParams.get('kind') as ConfigKind | null;
    const q = url.searchParams.get('q')?.toLowerCase();

    const items = store.configs
        .filter(
            (config) =>
                (!scope || config.scope === scope) &&
                (!kind || config.kind === kind) &&
                (!q || config.key.toLowerCase().includes(q)),
        )
        .sort((a, b) => a.key.localeCompare(b.key))
        .map(withRollout);

    return { status: 200, body: { items } };
}

/**
 * GET /admin/configs/{id}: карточка с исключениями или 404 NOT_FOUND.
 *
 * @param {URL} url
 * @returns {MockResponse}
 */
function getConfig(url: URL): MockResponse {
    const config = findConfig(url);
    if (!config) {
        return notFound();
    }

    const details: ConfigDetails = {
        ...withRollout(config),
        overrides: store.overrides[config.id] ?? [],
    };
    return { status: 200, body: details };
}

/**
 * POST /admin/configs: 201 с новой записью, 400 с ошибками полей или 409 ALREADY_EXISTS.
 *
 * @param {URL} _url
 * @param {{body: *}} request
 * @returns {MockResponse}
 */
function createConfig(_url: URL, { body }: { body: unknown }): MockResponse {
    const data = body as ConfigCreate;

    const fields = validateCreate(data);
    if (Object.keys(fields).length > 0) {
        return validationError(fields);
    }

    const key = `${data.scope}.${data.name}`;
    if (store.configs.some((config) => config.key === key)) {
        return error(409, 'ALREADY_EXISTS', `Настройка ${key} уже существует`);
    }

    const timestamp = now();
    const policy = data.kind === 'flag' ? policyById(data.rollout_policy_id ?? null) : undefined;
    let percent = data.kind === 'flag' ? (data.rollout_percent ?? null) : null;
    if (policy && percent !== null) {
        percent = roundDownToStage(percent, policy.stages);
    }

    const config: Config = {
        id: Math.max(0, ...store.configs.map((item) => item.id)) + 1,
        scope: data.scope,
        name: data.name,
        key,
        kind: data.kind,
        value_type: data.value_type,
        value: data.value as ConfigValue,
        rollout_percent: percent,
        constraints: data.value_type === 'number' ? (data.constraints ?? null) : null,
        rollout_policy_id: policy?.id ?? null,
        rollout: null,
        client_visible: data.client_visible ?? false,
        description: data.description ?? '',
        version: 1,
        overrides_count: 0,
        created_at: timestamp,
        updated_at: timestamp,
        updated_by: ADMIN,
    };

    store.configs.push(config);
    if (policy) {
        store.stage_changed_at[config.id] = timestamp;
    }
    addHistory(config, 'create', null, updatableFields(config));
    saveStore();

    return { status: 201, body: withRollout(config) };
}

/**
 * PUT /admin/configs/{id}: 200 с записью после сохранения.
 *
 * @param {URL} url
 * @param {{body: *}} request
 * @returns {MockResponse}
 */
function updateConfig(url: URL, { body }: { body: unknown }): MockResponse {
    const config = findConfig(url);
    if (!config) {
        return notFound();
    }

    return saveUpdate(config, body as ConfigUpdate);
}

/**
 * Сохраняет правку настройки. Общая часть PUT и отката из истории: проверки одни и те же.
 * Версия растёт на 1. Поля constraints, rollout_percent и rollout_policy_id, которых нет
 * в data, остаются прежними. При привязке регламента процент округляется вниз до ступени.
 * Если регламент уже привязан, поднять процент нельзя: 400 ROLLOUT_POLICY_VIOLATION.
 * Опустить можно всегда.
 *
 * @param {Config} config
 * @param {ConfigUpdate} data
 * @param {number} [revertedFrom] - ID записи истории, если это откат.
 * @returns {MockResponse}
 */
function saveUpdate(config: Config, data: ConfigUpdate, revertedFrom?: number): MockResponse {
    const fields = validateUpdate(config, data);
    if (Object.keys(fields).length > 0) {
        return validationError(fields);
    }

    if (data.version !== config.version) {
        return versionConflict();
    }

    const policyId =
        data.rollout_policy_id === undefined ? config.rollout_policy_id : data.rollout_policy_id;
    let percent =
        data.rollout_percent === undefined ? config.rollout_percent : data.rollout_percent;
    const policy = policyById(policyId);
    const currentPercent = config.rollout_percent ?? 0;

    if (policy && percent !== null) {
        if (policyId !== config.rollout_policy_id) {
            percent = roundDownToStage(percent, policy.stages);
        } else if (percent > currentPercent) {
            const next = nextStage(currentPercent, policy.stages);
            return error(
                400,
                'ROLLOUT_POLICY_VIOLATION',
                `Процент повышается только по ступеням регламента: следующая — ${next}%`,
            );
        }
    }

    const before = updatableFields(config);

    if (config.kind === 'flag') {
        if (percent !== config.rollout_percent || policyId !== config.rollout_policy_id) {
            store.stage_changed_at[config.id] = now();
        }
        config.rollout_percent = percent;
        config.rollout_policy_id = policyId ?? null;
    }
    if (config.value_type === 'number' && data.constraints !== undefined) {
        config.constraints = data.constraints;
    }
    config.value = data.value;
    config.client_visible = data.client_visible;
    config.description = data.description ?? '';
    config.version += 1;
    config.updated_at = now();
    config.updated_by = ADMIN;

    const changes = changedFields(before, updatableFields(config));
    const action = revertedFrom === undefined ? 'update' : 'revert';
    addHistory(config, action, changes.before, changes.after, revertedFrom);
    saveStore();

    return { status: 200, body: withRollout(config) };
}

/**
 * DELETE /admin/configs/{id}?version=N: 204 или 409 VERSION_CONFLICT.
 *
 * @param {URL} url
 * @returns {MockResponse}
 */
function deleteConfig(url: URL): MockResponse {
    const config = findConfig(url);
    if (!config) {
        return notFound();
    }

    const version = Number(url.searchParams.get('version'));
    if (!Number.isInteger(version) || version < 1) {
        return validationError({ version: 'Нужна версия из последнего GET' });
    }
    if (version !== config.version) {
        return versionConflict();
    }

    store.configs = store.configs.filter((item) => item.id !== config.id);
    delete store.overrides[config.id];
    addHistory(config, 'delete', updatableFields(config), null);
    saveStore();

    return { status: 204 };
}

/**
 * Проверяет тело POST /overrides: ровно одно из полей user_id или email и enabled.
 *
 * @param {OverrideUpsert} data
 * @returns {Object<string, string>} Ошибки по полям. Пустой объект -- ошибок нет.
 */
function validateOverride(data: OverrideUpsert): Record<string, string> {
    const fields: Record<string, string> = {};
    const { user_id: userId, email } = data;

    if (userId !== undefined && email !== undefined) {
        fields.email = 'Укажите что-то одно: email или user_id';
    } else if (userId === undefined && email === undefined) {
        fields.email = 'Укажите email или user_id';
    } else if (userId !== undefined) {
        if (!Number.isInteger(userId) || userId < 1) {
            fields.user_id = 'ID должен быть целым числом больше 0';
        }
    } else if (typeof email !== 'string' || !email.includes('@')) {
        fields.email = 'Некорректный email';
    }

    if (typeof data.enabled !== 'boolean') {
        fields.enabled = 'Нужно true или false';
    }

    return fields;
}

/**
 * Ищет пользователя по user_id или email. Email сравнивается без учёта регистра.
 *
 * @param {OverrideUpsert} data
 * @returns {UserRef|undefined}
 */
function findUser(data: OverrideUpsert): UserRef | undefined {
    if (data.user_id !== undefined) {
        return USERS.find((user) => user.user_id === data.user_id);
    }

    const email = data.email?.trim().toLowerCase();
    return USERS.find((user) => user.email === email);
}

/**
 * POST /admin/configs/{id}/overrides: 200 с исключением. Если у пользователя исключение
 * уже есть, меняет enabled, а время и автор создания остаются прежними.
 *
 * @param {URL} url
 * @param {{body: *}} request
 * @returns {MockResponse}
 */
function upsertOverride(url: URL, { body }: { body: unknown }): MockResponse {
    const config = findConfig(url);
    if (!config) {
        return notFound();
    }
    if (config.kind !== 'flag') {
        return error(400, 'NOT_A_FLAG', 'Исключения доступны только для флагов');
    }

    const data = body as OverrideUpsert;
    const fields = validateOverride(data);
    if (Object.keys(fields).length > 0) {
        return validationError(fields);
    }

    const user = findUser(data);
    if (!user) {
        return error(404, 'USER_NOT_FOUND', 'Пользователь не найден');
    }

    const overrides = (store.overrides[config.id] ??= []);
    const existing = overrides.find((item) => item.user_id === user.user_id);

    if (existing) {
        const before = overrideFields(existing);
        existing.enabled = data.enabled;
        addHistory(config, 'override_set', before, overrideFields(existing));
        saveStore();
        return { status: 200, body: existing };
    }

    if (overrides.length >= MAX_OVERRIDES) {
        return error(
            400,
            'TOO_MANY_OVERRIDES',
            'Слишком много исключений (максимум 10000). Используйте процент раскатки',
        );
    }

    const override: Override = {
        user_id: user.user_id,
        email: user.email,
        enabled: data.enabled,
        created_at: now(),
        created_by: ADMIN,
    };
    overrides.push(override);
    config.overrides_count = overrides.length;
    addHistory(config, 'override_set', null, overrideFields(override));
    saveStore();

    return { status: 200, body: override };
}

/**
 * DELETE /admin/configs/{id}/overrides/{user_id}: 204, даже если исключения не было.
 *
 * @param {URL} url
 * @returns {MockResponse}
 */
function deleteOverride(url: URL): MockResponse {
    const config = findConfig(url);
    if (!config) {
        return notFound();
    }

    const userId = Number(url.pathname.split('/').pop());
    const overrides = store.overrides[config.id] ?? [];
    const removed = overrides.find((item) => item.user_id === userId);
    if (!removed) {
        return { status: 204 };
    }

    store.overrides[config.id] = overrides.filter((item) => item !== removed);
    config.overrides_count = store.overrides[config.id].length;
    addHistory(config, 'override_delete', overrideFields(removed), null);
    saveStore();

    return { status: 204 };
}

/**
 * Меняет процент флага по регламенту: повышение ступени или откат. Версия растёт,
 * пауза до следующей ступени считается заново.
 *
 * @param {Config} config
 * @param {number} percent - Новый процент.
 * @param {HistoryAction} action - rollout_advance или rollout_rollback.
 * @returns {MockResponse}
 */
function changeStage(config: Config, percent: number, action: HistoryAction): MockResponse {
    const before = { rollout_percent: config.rollout_percent };
    const timestamp = now();

    config.rollout_percent = percent;
    config.version += 1;
    config.updated_at = timestamp;
    config.updated_by = ADMIN;
    store.stage_changed_at[config.id] = timestamp;

    addHistory(config, action, before, { rollout_percent: percent });
    saveStore();

    return { status: 200, body: withRollout(config) };
}

/**
 * @param {string} iso
 * @returns {string} Время для сообщения, например "12:31".
 */
const formatTime = (iso: string) =>
    new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

/**
 * POST /admin/configs/{id}/rollout/advance: следующая ступень регламента.
 *
 * @param {URL} url
 * @param {{body: *}} request
 * @returns {MockResponse}
 */
function advanceRollout(url: URL, { body }: { body: unknown }): MockResponse {
    const config = findConfig(url);
    if (!config) {
        return notFound();
    }

    const { version } = (body ?? {}) as { version?: unknown };
    if (typeof version !== 'number') {
        return validationError({ version: 'Нужна версия из последнего GET' });
    }
    if (version !== config.version) {
        return versionConflict();
    }

    const state = rolloutState(config);
    if (!state) {
        return error(400, 'NO_ROLLOUT_POLICY', 'У флага не задан регламент раскатки');
    }
    if (state.next_percent === null || state.next_available_at === null) {
        return error(400, 'ROLLOUT_FINISHED', 'Флаг уже раскатан на 100%');
    }
    if (!state.ready_for_approval) {
        const time = formatTime(state.next_available_at);
        return error(400, 'STAGE_TOO_EARLY', `Следующий этап доступен после ${time}`);
    }

    return changeStage(config, state.next_percent, 'rollout_advance');
}

/**
 * POST /admin/configs/{id}/rollout/rollback: откат до 0 или до ступени ниже текущей.
 * Пауза не нужна.
 *
 * @param {URL} url
 * @param {{body: *}} request
 * @returns {MockResponse}
 */
function rollbackRollout(url: URL, { body }: { body: unknown }): MockResponse {
    const config = findConfig(url);
    if (!config) {
        return notFound();
    }

    const { percent, version } = (body ?? {}) as { percent?: unknown; version?: unknown };
    if (typeof version !== 'number') {
        return validationError({ version: 'Нужна версия из последнего GET' });
    }

    const policy = policyById(config.rollout_policy_id);
    if (!policy) {
        return error(400, 'NO_ROLLOUT_POLICY', 'У флага не задан регламент раскатки');
    }

    const current = config.rollout_percent ?? 0;
    const allowed = [0, ...policy.stages].filter((stage) => stage < current);
    if (typeof percent !== 'number' || !allowed.includes(percent)) {
        const message =
            allowed.length > 0
                ? `Можно откатить до одного из значений: ${allowed.join(', ')}`
                : 'Флаг уже на 0%, откатывать некуда';
        return validationError({ percent: message });
    }
    if (version !== config.version) {
        return versionConflict();
    }

    return changeStage(config, percent, 'rollout_rollback');
}

const MAX_POLICY_NAME_LENGTH = 100;
const MAX_POLICY_STAGES = 20;

/**
 * Регламент в том виде, в каком его отдаёт API: с числом привязанных флагов.
 *
 * @param {Object} policy - Регламент из хранилища.
 * @returns {RolloutPolicy}
 */
function withFlagsCount(policy: MockStore['policies'][number]): RolloutPolicy {
    const flags = store.configs.filter((config) => config.rollout_policy_id === policy.id);
    return { ...policy, flags_count: flags.length };
}

/**
 * Проверяет тело POST и PUT /rollout-policies по правилам из YAML.
 *
 * @param {RolloutPolicyInput} data
 * @returns {Object<string, string>} Ошибки по полям. Пустой объект -- ошибок нет.
 */
function validatePolicy(data: RolloutPolicyInput): Record<string, string> {
    const fields: Record<string, string> = {};
    const name = typeof data.name === 'string' ? data.name.trim() : '';

    if (name.length < 1 || name.length > MAX_POLICY_NAME_LENGTH) {
        fields.name = `Название от 1 до ${MAX_POLICY_NAME_LENGTH} символов`;
    }

    const { stages } = data;
    const stagesFit =
        Array.isArray(stages) &&
        stages.length >= 2 &&
        stages.length <= MAX_POLICY_STAGES &&
        stages.every(
            (stage, index) =>
                Number.isInteger(stage) &&
                stage >= 1 &&
                stage <= 100 &&
                (index === 0 || stage > stages[index - 1]),
        ) &&
        stages[stages.length - 1] === 100;
    if (!stagesFit) {
        fields.stages = `От 2 до ${MAX_POLICY_STAGES} ступеней по возрастанию от 1 до 100, последняя — 100`;
    }

    const interval = data.min_interval_seconds;
    if (!Number.isInteger(interval) || interval < 0) {
        fields.min_interval_seconds = 'Целое число секунд, не меньше 0';
    }

    if (typeof data.requires_approval !== 'boolean') {
        fields.requires_approval = 'Нужно true или false';
    }

    return fields;
}

/**
 * Регламент из тела запроса без лишних полей.
 *
 * @param {RolloutPolicyInput} data - Уже проверенное тело.
 * @returns {RolloutPolicyInput}
 */
const policyFields = (data: RolloutPolicyInput): RolloutPolicyInput => ({
    name: data.name.trim(),
    stages: data.stages,
    min_interval_seconds: data.min_interval_seconds,
    requires_approval: data.requires_approval,
});

/**
 * @param {URL} url - Адрес вида /api/v1/admin/rollout-policies/1.
 * @returns {Object|undefined} Регламент с id из адреса.
 */
function findPolicy(url: URL) {
    const id = Number(url.pathname.split('/').pop());
    return store.policies.find((policy) => policy.id === id);
}

const policyNotFound = () => error(404, 'NOT_FOUND', 'Регламент не найден');

/**
 * GET /admin/rollout-policies.
 *
 * @returns {MockResponse}
 */
function listPolicies(): MockResponse {
    return { status: 200, body: { items: store.policies.map(withFlagsCount) } };
}

/**
 * POST /admin/rollout-policies: 201 с регламентом или 400 с ошибками полей.
 *
 * @param {URL} _url
 * @param {{body: *}} request
 * @returns {MockResponse}
 */
function createPolicy(_url: URL, { body }: { body: unknown }): MockResponse {
    const data = body as RolloutPolicyInput;
    const fields = validatePolicy(data);
    if (Object.keys(fields).length > 0) {
        return validationError(fields);
    }

    const policy = {
        id: Math.max(0, ...store.policies.map((item) => item.id)) + 1,
        ...policyFields(data),
    };
    store.policies.push(policy);
    addHistory(null, 'policy_create', null, { ...policy });
    saveStore();

    return { status: 201, body: withFlagsCount(policy) };
}

/**
 * PUT /admin/rollout-policies/{id}: 200 с регламентом. Проценты привязанных флагов
 * не меняются, следующая ступень берётся из нового списка.
 *
 * @param {URL} url
 * @param {{body: *}} request
 * @returns {MockResponse}
 */
function updatePolicy(url: URL, { body }: { body: unknown }): MockResponse {
    const policy = findPolicy(url);
    if (!policy) {
        return policyNotFound();
    }

    const data = body as RolloutPolicyInput;
    const fields = validatePolicy(data);
    if (Object.keys(fields).length > 0) {
        return validationError(fields);
    }

    const before = { ...policy };
    Object.assign(policy, policyFields(data));
    const changes = changedFields(before, { ...policy });
    addHistory(null, 'policy_update', changes.before, changes.after);
    saveStore();

    return { status: 200, body: withFlagsCount(policy) };
}

/**
 * DELETE /admin/rollout-policies/{id}: 204 или 409 POLICY_IN_USE, если к нему привязаны флаги.
 *
 * @param {URL} url
 * @returns {MockResponse}
 */
function deletePolicy(url: URL): MockResponse {
    const policy = findPolicy(url);
    if (!policy) {
        return policyNotFound();
    }
    if (withFlagsCount(policy).flags_count > 0) {
        return error(409, 'POLICY_IN_USE', 'Регламент используется флагами');
    }

    store.policies = store.policies.filter((item) => item !== policy);
    addHistory(null, 'policy_delete', { ...policy }, null);
    saveStore();

    return { status: 204 };
}

/**
 * GET /admin/admins.
 *
 * @returns {MockResponse}
 */
function listAdmins(): MockResponse {
    return { status: 200, body: { items: store.admins } };
}

/**
 * POST /admin/admins: 201 с новым админом, 404 USER_NOT_FOUND или 409 ALREADY_EXISTS.
 *
 * @param {URL} _url
 * @param {{body: *}} request
 * @returns {MockResponse}
 */
function addAdmin(_url: URL, { body }: { body: unknown }): MockResponse {
    const { email } = (body ?? {}) as { email?: unknown };
    if (typeof email !== 'string' || !email.includes('@')) {
        return validationError({ email: 'Некорректный email' });
    }

    const user = USERS.find((item) => item.email === email.trim().toLowerCase());
    if (!user) {
        return error(404, 'USER_NOT_FOUND', 'Пользователь не найден');
    }
    if (store.admins.some((admin) => admin.user_id === user.user_id)) {
        return error(409, 'ALREADY_EXISTS', `Пользователь ${user.email} уже администратор`);
    }

    const admin: Admin = { ...user, granted_by: ADMIN, created_at: now() };
    store.admins.push(admin);
    addHistory(null, 'admin_add', null, { ...user });
    saveStore();

    return { status: 201, body: admin };
}

/**
 * DELETE /admin/admins/{user_id}: 204, 404 или 400 LAST_ADMIN.
 *
 * @param {URL} url
 * @returns {MockResponse}
 */
function removeAdmin(url: URL): MockResponse {
    const userId = Number(url.pathname.split('/').pop());
    const admin = store.admins.find((item) => item.user_id === userId);
    if (!admin) {
        return error(404, 'NOT_FOUND', 'Администратор не найден');
    }
    if (store.admins.length === 1) {
        return error(400, 'LAST_ADMIN', 'Нельзя удалить последнего администратора');
    }

    store.admins = store.admins.filter((item) => item !== admin);
    addHistory(null, 'admin_remove', { user_id: admin.user_id, email: admin.email }, null);
    saveStore();

    return { status: 204 };
}

// Откатить можно только записи, у которых в before лежит прежнее значение настройки.
const REVERTIBLE_ACTIONS: HistoryAction[] = ['update', 'rollout_advance'];

/**
 * POST /admin/history/{id}/revert: записывает поля из before этой записи как новое значение.
 * Это обычная правка: те же проверки, версия растёт, в историю добавляется запись revert.
 *
 * @param {URL} url
 * @param {{body: *}} request
 * @returns {MockResponse}
 */
function revertHistory(url: URL, { body }: { body: unknown }): MockResponse {
    const segments = url.pathname.split('/');
    const historyId = Number(segments[segments.indexOf('history') + 1]);
    const entry = store.history.find((item) => item.id === historyId);
    if (!entry) {
        return error(404, 'NOT_FOUND', 'Запись истории не найдена');
    }
    if (!REVERTIBLE_ACTIONS.includes(entry.action) || !entry.before) {
        return validationError({
            history_id: 'Откатить можно только изменение настройки или повышение ступени',
        });
    }

    const config = store.configs.find((item) => item.id === entry.config_id);
    if (!config) {
        return notFound();
    }

    const { version } = (body ?? {}) as { version?: unknown };
    const data = {
        ...updatableFields(config),
        ...entry.before,
        version,
    } as ConfigUpdate;

    return saveUpdate(config, data, entry.id);
}

const USER_ID_PATTERN = /^[1-9][0-9]{0,18}$/;

/**
 * GET /admin/configs/{id}/evaluate?user_id=N: итог флага для пользователя. Существование
 * пользователя не проверяется: бакет определён для любого ID.
 *
 * @param {URL} url
 * @returns {MockResponse}
 */
function evaluateConfig(url: URL): MockResponse {
    const config = findConfig(url);
    if (!config) {
        return notFound();
    }
    if (config.kind !== 'flag') {
        return error(400, 'NOT_A_FLAG', 'Проверка доступна только для флагов');
    }

    const userId = url.searchParams.get('user_id') ?? '';
    if (!USER_ID_PATTERN.test(userId)) {
        return validationError({ user_id: 'ID — положительное целое число' });
    }

    const decision = decideFlag(config, store.overrides[config.id] ?? [], Number(userId));
    const result: EvaluateResult = {
        user_id: userId,
        ...decision,
        flag_version: config.version,
        config_revision: store.revision,
        evaluated_at: now(),
        source: 'saved_configuration',
    };

    return { status: 200, body: result };
}

/**
 * GET /admin/history: от новых записей к старым, с фильтром по config_id
 * и страницами по before_id.
 *
 * @param {URL} url
 * @returns {MockResponse}
 */
function listHistory(url: URL): MockResponse {
    const configId = url.searchParams.get('config_id');
    const beforeId = url.searchParams.get('before_id');
    const limit = Number(url.searchParams.get('limit') ?? 50);

    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        return validationError({ limit: 'Целое число от 1 до 100' });
    }

    const matching = store.history
        .filter(
            (entry) =>
                (configId === null || entry.config_id === Number(configId)) &&
                (beforeId === null || entry.id < Number(beforeId)),
        )
        .sort((a, b) => b.id - a.id);

    const items = matching.slice(0, limit);
    const hasMore = matching.length > limit;

    return {
        status: 200,
        body: { items, next_before_id: hasMore ? items[items.length - 1].id : null },
    };
}

// mockFetch заменяет числа в пути на {id}, поэтому запрос /admin/configs/12 попадает
// в маршрут /admin/configs/{id}, а /configs/12/overrides/104 -- в /configs/{id}/overrides/{id}.
export const ADMIN_MOCK_ROUTES: Record<string, MockRoute> = {
    'GET /api/v1/admin/me': adminOnly(() => ({ status: 200, body: ADMIN })),
    'GET /api/v1/admin/scopes': adminOnly(() => ({ status: 200, body: { items: SCOPES } })),
    'GET /api/v1/admin/configs': adminOnly(listConfigs),
    'POST /api/v1/admin/configs': adminOnly(createConfig),
    'GET /api/v1/admin/configs/{id}': adminOnly(getConfig),
    'PUT /api/v1/admin/configs/{id}': adminOnly(updateConfig),
    'DELETE /api/v1/admin/configs/{id}': adminOnly(deleteConfig),
    'POST /api/v1/admin/configs/{id}/overrides': adminOnly(upsertOverride),
    'DELETE /api/v1/admin/configs/{id}/overrides/{id}': adminOnly(deleteOverride),
    'GET /api/v1/admin/configs/{id}/evaluate': adminOnly(evaluateConfig),
    'POST /api/v1/admin/configs/{id}/rollout/advance': adminOnly(advanceRollout),
    'POST /api/v1/admin/configs/{id}/rollout/rollback': adminOnly(rollbackRollout),
    'GET /api/v1/admin/history': adminOnly(listHistory),
    'POST /api/v1/admin/history/{id}/revert': adminOnly(revertHistory),
    'GET /api/v1/admin/admins': adminOnly(listAdmins),
    'POST /api/v1/admin/admins': adminOnly(addAdmin),
    'DELETE /api/v1/admin/admins/{id}': adminOnly(removeAdmin),
    'GET /api/v1/admin/rollout-policies': adminOnly(listPolicies),
    'POST /api/v1/admin/rollout-policies': adminOnly(createPolicy),
    'PUT /api/v1/admin/rollout-policies/{id}': adminOnly(updatePolicy),
    'DELETE /api/v1/admin/rollout-policies/{id}': adminOnly(deletePolicy),
};

/**
 * Бакет пользователя 0--9999 для процента раскатки. Бэкенд считает его через SHA-256,
 * а в моке достаточно любого стабильного хеша: один и тот же пользователь
 * всегда попадает в один бакет. Поэтому результаты мока и бэкенда для 10% могут различаться.
 *
 * @param {Config} flag
 * @param {number} userId
 * @returns {number}
 */
function mockBucket(flag: Config, userId: number): number {
    let hash = 2166136261;
    for (const char of `${flag.key}:${userId}`) {
        hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    }
    return (hash >>> 0) % 10_000;
}

/** Решение по флагу для одного пользователя. */
interface FlagDecision {
    /** Включён ли флаг. */
    enabled: boolean;
    /** Почему. */
    reason: EvaluateReason;
    /** Бакет пользователя. Только для rollout и outside_rollout. */
    bucket: number | null;
    /** rollout_percent * 100. Только для rollout и outside_rollout. */
    threshold: number | null;
}

/**
 * Считает флаг для вошедшего пользователя в том же порядке, что бэкенд: глобальное выключение,
 * персональное исключение, процент. Этим же кодом пользуются /config и evaluate.
 *
 * @param {Config} flag
 * @param {Override[]} overrides - Исключения этого флага.
 * @param {number} userId
 * @returns {FlagDecision}
 */
function decideFlag(flag: Config, overrides: Override[], userId: number): FlagDecision {
    if (flag.value === false) {
        return { enabled: false, reason: 'globally_disabled', bucket: null, threshold: null };
    }

    const override = overrides.find((item) => item.user_id === userId);
    if (override) {
        const reason = override.enabled ? 'included' : 'excluded';
        return { enabled: override.enabled, reason, bucket: null, threshold: null };
    }

    const bucket = mockBucket(flag, userId);
    const threshold = (flag.rollout_percent ?? 0) * 100;
    const enabled = bucket < threshold;

    return { enabled, reason: enabled ? 'rollout' : 'outside_rollout', bucket, threshold };
}

/**
 * Тело ответа продуктового GET /api/v1/config. Читает хранилище заново, чтобы правка
 * из админки в другой вкладке попала в продукт без перезагрузки.
 *
 * @param {number|null} userId - Пользователь из сессии, null для гостя.
 * @returns {ClientConfig}
 */
export function clientConfigBody(userId: number | null): ClientConfig {
    const current = loadStore();
    const body: ClientConfig = { revision: current.revision ?? 0, flags: {}, config: {} };

    for (const item of current.configs) {
        if (!item.client_visible) {
            continue;
        }

        if (item.kind === 'flag') {
            const overrides = current.overrides[item.id] ?? [];
            // Гость не получает флагов, на бэке это причина anonymous.
            body.flags[item.key] = userId !== null && decideFlag(item, overrides, userId).enabled;
        } else {
            body.config[item.key] = item.value;
        }
    }

    return body;
}
