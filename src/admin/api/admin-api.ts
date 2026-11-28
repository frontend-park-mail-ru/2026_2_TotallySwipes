import { ApiError, request } from '../../api/api.js';
import type {
    Admin,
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
    RolloutPolicy,
    RolloutPolicyInput,
    ItemsResponse,
    ScopeInfo,
    UserRef,
} from './admin-api.types.js';

const ADMIN = '/admin';

/**
 * Проверяет, что запрос отклонён из-за отсутствия прав администратора.
 * Ошибку CSRF_INVALID с тем же статусом 403 не считает отказом в доступе.
 *
 * @param {*} error - Ошибка из запроса к админскому API.
 * @returns {boolean} true, если бэкенд ответил 403 FORBIDDEN.
 */
export function isForbidden(error: unknown): boolean {
    return error instanceof ApiError && error.status === 403 && error.code === 'FORBIDDEN';
}

/**
 * Возвращает текущего администратора. Админка вызывает этот запрос первым при запуске:
 * 401 означает, что нужен вход, 403 -- что у пользователя нет прав.
 *
 * @returns {Promise<UserRef>} ID и email администратора.
 * @throws {ApiError}
 */
export function getAdminMe(): Promise<UserRef> {
    return request<UserRef>(`${ADMIN}/me`);
}

/**
 * Возвращает список scope для фильтра в списке и выпадающего списка в форме.
 *
 * @returns {Promise<ScopeInfo[]>}
 * @throws {ApiError}
 */
export async function listScopes(): Promise<ScopeInfo[]> {
    const { items } = await request<ItemsResponse<ScopeInfo>>(`${ADMIN}/scopes`);
    return items;
}

/**
 * Возвращает конфиги и флаги, отсортированные по ключу. Пустые фильтры не отправляются.
 *
 * @param {ConfigsFilter} [filter]
 * @param {Scope} [filter.scope] - Только записи этого scope.
 * @param {ConfigKind} [filter.kind] - Только флаги или только конфиги.
 * @param {string} [filter.q] - Подстрока в ключе `scope.name`, регистр не учитывается.
 * @returns {Promise<Config[]>}
 * @throws {ApiError}
 */
export async function listConfigs(filter: ConfigsFilter = {}): Promise<Config[]> {
    // buildUrl пропускает только undefined и null, поэтому пустую строку тоже превращаем в undefined.
    const search = filter.q?.trim();
    const q = search ? search : undefined;

    const { items } = await request<ItemsResponse<Config>>(`${ADMIN}/configs`, {
        query: { scope: filter.scope, kind: filter.kind, q },
    });
    return items;
}

/**
 * Возвращает карточку конфига или флага с персональными исключениями.
 *
 * @param {number} configId
 * @returns {Promise<ConfigDetails>}
 * @throws {ApiError} 404 NOT_FOUND, если настройки нет или она удалена.
 */
export function getConfig(configId: number): Promise<ConfigDetails> {
    return request<ConfigDetails>(`${ADMIN}/configs/${configId}`);
}

/**
 * Создаёт конфиг или флаг.
 *
 * @param {ConfigCreate} data
 * @returns {Promise<Config>} Созданная запись, по её id можно открыть карточку.
 * @throws {ApiError} 400 VALIDATION_ERROR с ошибками в fields, 409 ALREADY_EXISTS, если scope.name занят.
 */
export function createConfig(data: ConfigCreate): Promise<Config> {
    return request<Config>(`${ADMIN}/configs`, { method: 'POST', body: data });
}

/**
 * Сохраняет изменения настройки. В data.version передаётся версия из последнего GET.
 *
 * @param {number} configId
 * @param {ConfigUpdate} data
 * @returns {Promise<Config>} Запись после сохранения, с новой версией.
 * @throws {ApiError} 400 VALIDATION_ERROR, 404 NOT_FOUND, 409 VERSION_CONFLICT, если запись уже изменили.
 */
export function updateConfig(configId: number, data: ConfigUpdate): Promise<Config> {
    return request<Config>(`${ADMIN}/configs/${configId}`, { method: 'PUT', body: data });
}

/**
 * Удаляет настройку. Продукт после этого берёт значение по умолчанию из кода.
 *
 * @param {number} configId
 * @param {number} version - Версия из последнего GET.
 * @returns {Promise<null>} У ответа 204 тела нет.
 * @throws {ApiError} 404 NOT_FOUND, 409 VERSION_CONFLICT, если запись уже изменили.
 */
export function deleteConfig(configId: number, version: number): Promise<null> {
    return request<null>(`${ADMIN}/configs/${configId}`, {
        method: 'DELETE',
        query: { version },
    });
}

/**
 * Принудительно включает или выключает флаг одному пользователю. Если исключение
 * для этого пользователя уже есть, меняет у него enabled. Глобальное выключение
 * (value = false) сильнее любого исключения.
 *
 * @param {number} configId - ID флага.
 * @param {OverrideUpsert} data - user_id или email и решение enabled.
 * @returns {Promise<Override>} Сохранённое исключение.
 * @throws {ApiError} 400 NOT_A_FLAG, TOO_MANY_OVERRIDES или VALIDATION_ERROR,
 * 404 NOT_FOUND или USER_NOT_FOUND.
 */
export function upsertOverride(configId: number, data: OverrideUpsert): Promise<Override> {
    return request<Override>(`${ADMIN}/configs/${configId}/overrides`, {
        method: 'POST',
        body: data,
    });
}

/**
 * Удаляет исключение. Пользователь снова попадает под процент раскатки.
 * Если исключения не было, сервер всё равно отвечает 204.
 *
 * @param {number} configId - ID флага.
 * @param {number} userId
 * @returns {Promise<null>} У ответа 204 тела нет.
 * @throws {ApiError} 404 NOT_FOUND, если флага нет.
 */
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

/**
 * Возвращает регламенты раскатки.
 *
 * @returns {Promise<RolloutPolicy[]>}
 * @throws {ApiError}
 */
export async function listRolloutPolicies(): Promise<RolloutPolicy[]> {
    const { items } = await request<ItemsResponse<RolloutPolicy>>(`${ADMIN}/rollout-policies`);
    return items;
}

/**
 * Создаёт регламент раскатки.
 *
 * @param {RolloutPolicyInput} data
 * @returns {Promise<RolloutPolicy>}
 * @throws {ApiError} 400 VALIDATION_ERROR с ошибками в fields, например у stages.
 */
export function createRolloutPolicy(data: RolloutPolicyInput): Promise<RolloutPolicy> {
    return request<RolloutPolicy>(`${ADMIN}/rollout-policies`, { method: 'POST', body: data });
}

/**
 * Изменяет регламент. Привязанные флаги остаются на текущем проценте,
 * а следующая ступень берётся уже из нового списка.
 *
 * @param {number} policyId
 * @param {RolloutPolicyInput} data
 * @returns {Promise<RolloutPolicy>}
 * @throws {ApiError} 400 VALIDATION_ERROR, 404 NOT_FOUND.
 */
export function updateRolloutPolicy(
    policyId: number,
    data: RolloutPolicyInput,
): Promise<RolloutPolicy> {
    return request<RolloutPolicy>(`${ADMIN}/rollout-policies/${policyId}`, {
        method: 'PUT',
        body: data,
    });
}

/**
 * Удаляет регламент. Регламент, к которому привязаны флаги, удалить нельзя.
 *
 * @param {number} policyId
 * @returns {Promise<null>} У ответа 204 тела нет.
 * @throws {ApiError} 404 NOT_FOUND, 409 POLICY_IN_USE.
 */
export function deleteRolloutPolicy(policyId: number): Promise<null> {
    return request<null>(`${ADMIN}/rollout-policies/${policyId}`, { method: 'DELETE' });
}

/**
 * Переводит флаг на следующую ступень регламента. Доступно, когда у rollout
 * ready_for_approval = true: с прошлой смены ступени прошла пауза из регламента.
 *
 * @param {number} configId - ID флага.
 * @param {number} version - Версия из последнего GET.
 * @returns {Promise<Config>} Флаг с новым процентом и новой версией.
 * @throws {ApiError} 400 STAGE_TOO_EARLY, NO_ROLLOUT_POLICY или ROLLOUT_FINISHED,
 * 404 NOT_FOUND, 409 VERSION_CONFLICT.
 */
export function advanceRollout(configId: number, version: number): Promise<Config> {
    return request<Config>(`${ADMIN}/configs/${configId}/rollout/advance`, {
        method: 'POST',
        body: { version },
    });
}

/**
 * Аварийный откат раскатки до меньшей ступени регламента или до 0. Ждать паузу не нужно.
 *
 * @param {number} configId - ID флага.
 * @param {number} percent - 0 или ступень регламента ниже текущего процента.
 * @param {number} version - Версия из последнего GET.
 * @returns {Promise<Config>} Флаг с новым процентом и новой версией.
 * @throws {ApiError} 400 NO_ROLLOUT_POLICY или VALIDATION_ERROR с ошибкой в fields.percent,
 * 404 NOT_FOUND, 409 VERSION_CONFLICT.
 */
export function rollbackRollout(
    configId: number,
    percent: number,
    version: number,
): Promise<Config> {
    return request<Config>(`${ADMIN}/configs/${configId}/rollout/rollback`, {
        method: 'POST',
        body: { percent, version },
    });
}

/**
 * Возвращает администраторов.
 *
 * @returns {Promise<Admin[]>}
 * @throws {ApiError}
 */
export async function listAdmins(): Promise<Admin[]> {
    const { items } = await request<ItemsResponse<Admin>>(`${ADMIN}/admins`);
    return items;
}

/**
 * Выдаёт пользователю доступ к админке. Доступ действует сразу, перелогин не нужен.
 *
 * @param {string} email - Email пользователя продукта.
 * @returns {Promise<Admin>} Новый администратор.
 * @throws {ApiError} 400 VALIDATION_ERROR, 404 USER_NOT_FOUND, 409 ALREADY_EXISTS,
 * если пользователь уже администратор.
 */
export function addAdmin(email: string): Promise<Admin> {
    return request<Admin>(`${ADMIN}/admins`, { method: 'POST', body: { email: email.trim() } });
}

/**
 * Отзывает доступ к админке. Действует сразу, в том числе для уже открытой админки.
 * Если отозвать доступ у себя, следующий запрос получит 403.
 *
 * @param {number} userId
 * @returns {Promise<null>} У ответа 204 тела нет.
 * @throws {ApiError} 400 LAST_ADMIN, если это последний администратор, 404 NOT_FOUND.
 */
export function removeAdmin(userId: number): Promise<null> {
    return request<null>(`${ADMIN}/admins/${userId}`, { method: 'DELETE' });
}

/**
 * Возвращает значение из записи истории: поля из её before записываются как новое значение.
 * Это обычная правка: те же проверки, версия растёт, в истории появляется запись revert.
 * Откатить можно только записи update и rollout_advance.
 *
 * @param {number} historyId - ID записи истории.
 * @param {number} version - Текущая версия настройки из последнего GET.
 * @returns {Promise<Config>} Настройка после отката.
 * @throws {ApiError} 400 VALIDATION_ERROR или ROLLOUT_POLICY_VIOLATION, 404 NOT_FOUND,
 * 409 VERSION_CONFLICT.
 */
export function revertHistory(historyId: number, version: number): Promise<Config> {
    return request<Config>(`${ADMIN}/history/${historyId}/revert`, {
        method: 'POST',
        body: { version },
    });
}
