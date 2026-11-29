import type { MockHandler, MockResponse, MockRoute } from '../../api/mocks.js';
import type { ClientConfig } from '../../api/api.types.js';
import type {
    Admin,
    AdminReport,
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
    /** Администраторы. Права в моках проверяются по этому списку. */
    admins: Admin[];
}

const INITIAL_ADMINS: Admin[] = [
    { ...ADMIN, granted_by: null, created_at: '2026-11-28T10:00:00Z' },
];

const INITIAL_STORE: MockStore = {
    revision: 1,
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
            id: 13,
            scope: 'profile',
            name: 'max_photos',
            key: 'profile.max_photos',
            kind: 'config',
            value_type: 'number',
            value: 6,
            rollout_percent: null,
            constraints: { min: 1, max: 20, integer: true },
            client_visible: true,
            description: 'Максимальное количество фото в анкете',
            version: 1,
            overrides_count: 0,
            created_at: '2026-11-28T10:40:00Z',
            updated_at: '2026-11-28T10:40:00Z',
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
            client_visible: true,
            description: 'Допустимые форматы и размер фото',
            version: 1,
            overrides_count: 0,
            created_at: '2026-11-28T10:40:00Z',
            updated_at: '2026-11-28T10:40:00Z',
            updated_by: ADMIN,
        },
        {
            id: 15,
            scope: 'frontend',
            name: 'map_enabled',
            key: 'frontend.map_enabled',
            kind: 'flag',
            value_type: 'bool',
            value: true,
            rollout_percent: 100,
            constraints: null,
            client_visible: true,
            description: 'Интерактивная карта в редактировании профиля',
            version: 1,
            overrides_count: 0,
            created_at: '2026-11-28T10:40:00Z',
            updated_at: '2026-11-28T10:40:00Z',
            updated_by: ADMIN,
        },
        {
            id: 16,
            scope: 'matching',
            name: 'timepad_events_limit',
            key: 'matching.timepad_events_limit',
            kind: 'config',
            value_type: 'number',
            value: 10,
            rollout_percent: null,
            constraints: { min: 1, max: 30, integer: true },
            client_visible: false,
            description: 'Максимальное количество событий в новом подборе',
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
              admins: structuredClone(INITIAL_ADMINS),
              ...JSON.parse(saved),
          }
        : structuredClone(INITIAL_STORE);
}

export function mockConfigValue(key: string): ConfigValue | undefined {
    return loadStore().configs.find((item) => item.kind === 'config' && item.key === key)?.value;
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
 * @param {Config|null} config - Настройка, которую изменили. null для действий с админами.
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
    'constraints',
    'client_visible',
    'description',
] as const;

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
        .sort((a, b) => a.key.localeCompare(b.key));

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
        ...config,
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
    const config: Config = {
        id: Math.max(0, ...store.configs.map((item) => item.id)) + 1,
        scope: data.scope,
        name: data.name,
        key,
        kind: data.kind,
        value_type: data.value_type,
        value: data.value as ConfigValue,
        rollout_percent: data.kind === 'flag' ? (data.rollout_percent ?? null) : null,
        constraints: data.value_type === 'number' ? (data.constraints ?? null) : null,
        client_visible: data.client_visible ?? false,
        description: data.description ?? '',
        version: 1,
        overrides_count: 0,
        created_at: timestamp,
        updated_at: timestamp,
        updated_by: ADMIN,
    };

    store.configs.push(config);
    addHistory(config, 'create', null, updatableFields(config));
    saveStore();

    return { status: 201, body: config };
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
 * Версия растёт на 1. Поля constraints и rollout_percent, которых нет в data,
 * остаются прежними.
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

    const next: Config = {
        ...config,
        value: data.value,
        client_visible: data.client_visible,
        description: data.description ?? '',
    };
    if (config.kind === 'flag' && data.rollout_percent !== undefined) {
        next.rollout_percent = data.rollout_percent;
    }
    if (config.value_type === 'number' && data.constraints !== undefined) {
        next.constraints = data.constraints;
    }

    // Как на бэке: если ничего не изменилось, версия не растёт и запись в историю не пишется.
    const changes = changedFields(updatableFields(config), updatableFields(next));
    if (Object.keys(changes.after).length === 0) {
        return { status: 200, body: config };
    }

    Object.assign(config, next, {
        version: config.version + 1,
        updated_at: now(),
        updated_by: ADMIN,
    });

    const action = revertedFrom === undefined ? 'update' : 'revert';
    addHistory(config, action, changes.before, changes.after, revertedFrom);
    saveStore();

    return { status: 200, body: config };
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

// Откатить можно правку и откат: у них в before лежит прежнее значение настройки. Так решает бэк.
const REVERTIBLE_ACTIONS: HistoryAction[] = ['update', 'revert'];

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
        return error(400, 'NOT_REVERTIBLE', 'Эту запись истории нельзя вернуть');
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

const REPORTS_KEY = 'mock-reports';
const INITIAL_REPORTS: AdminReport[] = [
    {
        id: 3,
        author_id: 201,
        reported_user_id: 200,
        reason: 'spam',
        text: 'Рассылает рекламу',
        status: 'pending',
        created_at: '2026-11-29T12:00:00Z',
        reviewed_by: null,
        reviewed_at: null,
        review_comment: null,
    },
    {
        id: 2,
        author_id: 202,
        reported_user_id: 201,
        reason: 'Другая причина',
        text: 'Прошу проверить профиль',
        status: 'pending',
        created_at: '2026-11-29T11:00:00Z',
        reviewed_by: null,
        reviewed_at: null,
        review_comment: null,
    },
    {
        id: 1,
        author_id: 200,
        reported_user_id: 202,
        reason: 'Поддельный профиль',
        text: 'Данные в анкете вызывают вопросы',
        status: 'pending',
        created_at: '2026-11-29T10:00:00Z',
        reviewed_by: null,
        reviewed_at: null,
        review_comment: null,
    },
];

function loadReports(): AdminReport[] {
    return JSON.parse(
        localStorage.getItem(REPORTS_KEY) ?? JSON.stringify(INITIAL_REPORTS),
    ) as AdminReport[];
}

function saveReports(reports: AdminReport[]): void {
    localStorage.setItem(REPORTS_KEY, JSON.stringify(reports));
}

export function addMockReport(
    authorId: number,
    reportedUserId: number,
    reason: string,
    text: string,
): void {
    const reports = loadReports();
    reports.push({
        id: Math.max(0, ...reports.map((report) => report.id)) + 1,
        author_id: authorId,
        reported_user_id: reportedUserId,
        reason,
        text,
        status: 'pending',
        created_at: new Date().toISOString(),
        reviewed_by: null,
        reviewed_at: null,
        review_comment: null,
    });
    saveReports(reports);
}

function listReports(url: URL): MockResponse {
    const rawLimit = url.searchParams.get('limit');
    const limit = rawLimit === null ? 20 : Number(rawLimit);
    if (
        rawLimit !== null &&
        (!/^\d+$/.test(rawLimit) || !Number.isInteger(limit) || limit < 1 || limit > 100)
    ) {
        return validationError({ limit: 'Целое число от 1 до 100' });
    }
    const cursor = url.searchParams.get('cursor');
    const beforeId = cursor === null ? Infinity : Number(cursor);
    if (
        cursor !== null &&
        (!/^\d+$/.test(cursor) || !Number.isSafeInteger(beforeId) || beforeId < 1)
    ) {
        return validationError({ cursor: 'Нужен положительный ID' });
    }
    const remaining = loadReports()
        .filter((report) => report.status === 'pending' && report.id < beforeId)
        .sort((a, b) => b.id - a.id);
    const items = remaining.slice(0, limit);
    const next_cursor = remaining.length > limit ? items[limit - 1].id : null;
    return { status: 200, body: { items, next_cursor } };
}

function reviewReport(url: URL, { body }: { body: unknown }): MockResponse {
    const rawId = url.pathname.split('/').at(-2) ?? '';
    const id = Number(rawId);
    if (!/^\d+$/.test(rawId) || !Number.isSafeInteger(id) || id < 1)
        return validationError({ id: 'Нужен положительный ID' });
    if (
        !isPlainObject(body) ||
        (body.status !== 'resolved' && body.status !== 'rejected') ||
        typeof body.block_user !== 'boolean' ||
        (body.status === 'rejected' && body.block_user) ||
        (body.comment !== undefined && typeof body.comment !== 'string')
    ) {
        return validationError({ report: 'Некорректное решение' });
    }
    const reports = loadReports();
    const report = reports.find((item) => item.id === id);
    if (!report) return error(404, 'REPORT_NOT_FOUND', 'Жалоба не найдена');
    if (report.status !== 'pending')
        return error(409, 'REPORT_ALREADY_REVIEWED', 'Жалоба уже рассмотрена');
    report.status = body.status;
    report.reviewed_by = ADMIN.user_id;
    report.reviewed_at = new Date().toISOString();
    report.review_comment = typeof body.comment === 'string' ? body.comment : null;
    saveReports(reports);
    return { status: 200, body: report };
}

// mockFetch заменяет числа в пути мок-ручки на {id}.
export const ADMIN_MOCK_ROUTES: Record<string, MockRoute> = {
    'GET /api/v1/admin/reports': adminOnly(listReports),
    'POST /api/v1/admin/reports/{id}/review': adminOnly(reviewReport),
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
    'GET /api/v1/admin/history': adminOnly(listHistory),
    'POST /api/v1/admin/history/{id}/revert': adminOnly(revertHistory),
    'GET /api/v1/admin/admins': adminOnly(listAdmins),
    'POST /api/v1/admin/admins': adminOnly(addAdmin),
    'DELETE /api/v1/admin/admins/{id}': adminOnly(removeAdmin),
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
