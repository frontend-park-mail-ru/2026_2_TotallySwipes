import { ApiError, request } from '../../api/api.js';
import type {
    Config,
    ConfigCreate,
    ConfigDetails,
    ConfigsFilter,
    ConfigUpdate,
    EvaluateResult,
    HistoryFilter,
    HistoryPage,
    Override,
    OverrideUpsert,
    ItemsResponse,
    ScopeInfo,
    UserRef,
} from './admin-api.types.js';

// Запросы OnlineConf используют общую сессию и CSRF-защиту продукта.
const ADMIN = '/admin';

/** Отличает отказ в доступе от ошибки CSRF с тем же статусом 403. */
export function isForbidden(error: unknown): boolean {
    return error instanceof ApiError && error.status === 403 && error.code === 'FORBIDDEN';
}

/** Проверяет доступ при входе в админку. 401 требует входа, 403 означает отказ в доступе. */
export function getAdminMe(): Promise<UserRef> {
    return request<UserRef>(`${ADMIN}/me`);
}

export async function listScopes(): Promise<ScopeInfo[]> {
    const { items } = await request<ItemsResponse<ScopeInfo>>(`${ADMIN}/scopes`);
    return items;
}

/** Возвращает настройки, отсортированные по ключу. */
export async function listConfigs(filter: ConfigsFilter = {}): Promise<Config[]> {
    const search = filter.q?.trim();
    const q = search ? search : undefined;

    const { items } = await request<ItemsResponse<Config>>(`${ADMIN}/configs`, {
        query: { scope: filter.scope, kind: filter.kind, q },
    });
    return items;
}

export function getConfig(configId: number): Promise<ConfigDetails> {
    return request<ConfigDetails>(`${ADMIN}/configs/${configId}`);
}

/** Ошибка ALREADY_EXISTS означает, что ключ scope.name уже занят. */
export function createConfig(data: ConfigCreate): Promise<Config> {
    return request<Config>(`${ADMIN}/configs`, { method: 'POST', body: data });
}

export function updateConfig(configId: number, data: ConfigUpdate): Promise<Config> {
    return request<Config>(`${ADMIN}/configs/${configId}`, { method: 'PUT', body: data });
}

/** Удаляет настройку по версии из последнего GET. */
export function deleteConfig(configId: number, version: number): Promise<null> {
    return request<null>(`${ADMIN}/configs/${configId}`, {
        method: 'DELETE',
        query: { version },
    });
}

/** Повторный запрос для того же пользователя обновляет существующее исключение. */
export function upsertOverride(configId: number, data: OverrideUpsert): Promise<Override> {
    return request<Override>(`${ADMIN}/configs/${configId}/overrides`, {
        method: 'POST',
        body: data,
    });
}

/** Отсутствующее исключение тоже даёт успешный ответ 204. */
export function deleteOverride(configId: number, userId: number): Promise<null> {
    return request<null>(`${ADMIN}/configs/${configId}/overrides/${userId}`, {
        method: 'DELETE',
    });
}

/**
 * Возвращает страницу истории изменений, от новых записей к старым.
 * Следующая страница: тот же фильтр и beforeId = next_before_id из прошлого ответа.
 *
 * @param {HistoryFilter} [filter]
 * @param {number} [filter.configId] - Только записи этой настройки, для карточки.
 * @param {number} [filter.beforeId] - Записи старше этой.
 * @param {number} [filter.limit] - Сколько записей вернуть, 1--100.
 * @returns {Promise<HistoryPage>}
 * @throws {ApiError}
 */
export function listHistory(filter: HistoryFilter = {}): Promise<HistoryPage> {
    return request<HistoryPage>(`${ADMIN}/history`, {
        query: { config_id: filter.configId, before_id: filter.beforeId, limit: filter.limit },
    });
}

/**
 * Проверяет, включён ли флаг у пользователя, с учётом глобального выключателя, исключений
 * и процента. Ничего не меняет. Считает по последней сохранённой версии флага:
 * продукт применяет её в течение минуты.
 *
 * @param {number} configId - ID флага.
 * @param {string} userId - ID пользователя строкой, как его ввёл админ.
 * @returns {Promise<EvaluateResult>} Решение, причина и версия флага.
 * @throws {ApiError} 400 NOT_A_FLAG или VALIDATION_ERROR с ошибкой в fields.user_id, 404 NOT_FOUND.
 */
export function evaluateFlag(configId: number, userId: string): Promise<EvaluateResult> {
    return request<EvaluateResult>(`${ADMIN}/configs/${configId}/evaluate`, {
        query: { user_id: userId.trim() },
    });
}
