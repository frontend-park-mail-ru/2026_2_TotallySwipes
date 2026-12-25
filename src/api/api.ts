import type {
    AuthResponse,
    ChatDetails,
    ChatMessage,
    ChatMessagesPage,
    ChatMessagesParams,
    ChatsResponse,
    ChatSummary,
    CitySearchResponse,
    ClientConfig,
    CompatibilityTest,
    Coordinates,
    CsrfResponse,
    EventsPage,
    FeedPage,
    FeedParams,
    LocationPreview,
    LocationResponse,
    MatchedProfile,
    MatchesPage,
    MatchesParams,
    PhotosResponse,
    PlaceSearchParams,
    PlaceSearchResultParams,
    PlaceSearchStateParams,
    Profile,
    ProfileShort,
    SearchFilter,
    SendReportRequest,
    SuperlikesBalance,
    SuperlikesPayment,
    SuperlikesPrice,
    SwipeAction,
    SwipeResult,
    TestAnswer,
    TestResult,
    UpdateProfileRequest,
} from './api.types.js';
import { fetchApi, USE_MOCKS } from './mock-fetch.js';

const API_URL = import.meta.env.VITE_API_URL;

const SWIPE_ACTIONS = {
    like: 'like',
    dislike: 'dislike',
    super: 'super_like',
};

type QueryParams = Record<string, string | number | null | undefined>;

interface RequestOptions {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    query?: QueryParams;
    body?: object | FormData;
    idempotencyKey?: string;
    /** Позволяет прервать запрос, например по таймауту. Прерванный запрос даёт NetworkError. */
    signal?: AbortSignal;
}

interface SwipeOperation {
    key: string;
    request?: Promise<SwipeResult | null>;
}

const pendingSwipes = new Map<string, SwipeOperation>();

// Покупка без известного результата. Повтор с тем же ключом не создаёт второй платёж.
let pendingPurchase: { quantity: number; key: string } | null = null;

export class NetworkError extends Error {
    constructor(cause: unknown) {
        super('Не удалось связаться с сервером', { cause });
        this.name = 'NetworkError';
    }
}

/**
 * Ошибка ответа API с HTTP-статусом и кодом ошибки бэкенда.
 */
export class ApiError extends Error {
    status: number;
    code: string;
    fields: Record<string, string> | null;
    superlikes: SuperlikesBalance | null;

    /**
     * @param {number} status - HTTP-статус ответа.
     * @param {string} code - Код ошибки из ответа бэкенда.
     * @param {string} message - Текст ошибки для пользователя.
     * @param {Object<string, string>|null} [fields] - Ошибки по отдельным полям формы.
     * @param {SuperlikesBalance|null} [superlikes] - Снимок баланса при отказе в суперлайке.
     */
    constructor(
        status: number,
        code: string,
        message: string,
        fields: Record<string, string> | null = null,
        superlikes: SuperlikesBalance | null = null,
    ) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.code = code;
        this.fields = fields;
        this.superlikes = superlikes;
    }
}

function readSuperlikesBalance(
    snapshot: SuperlikesBalance | null | undefined,
): SuperlikesBalance | null {
    if (!snapshot) return null;

    const { balance, version } = snapshot;
    if (
        typeof balance !== 'number' ||
        typeof version !== 'number' ||
        !Number.isSafeInteger(balance) ||
        !Number.isSafeInteger(version) ||
        balance < 0 ||
        version < 0
    ) {
        return null;
    }

    return { balance, version };
}

/**
 * Собирает полный URL запроса, пропуская пустые query-параметры.
 *
 * @param {string} path - Путь относительно API_URL.
 * @param {Object<string, *>} [query] - Query-параметры.
 * @returns {string}
 */
function buildUrl(path: string, query: QueryParams = {}): string {
    const params = new URLSearchParams();

    for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null) {
            params.set(key, String(value));
        }
    }

    const search = params.toString();
    return `${API_URL}${path}${search ? `?${search}` : ''}`;
}

let refreshPromise: Promise<null> | null = null;
let handleUnauthorized: () => void = () => {};
let handleFeatureDisabled: () => void = () => {};
let handleAccountBlocked: () => void = () => {};
let accountBlockedError: ApiError | null = null;

/**
 * Задаёт обработчик, который вызывается, когда сессию не удалось обновить.
 *
 * @param {Function} callback
 */
export function onUnauthorized(callback: () => void) {
    handleUnauthorized = callback;
}

export function onAccountBlocked(callback: () => void): void {
    handleAccountBlocked = callback;
}

/**
 * Задаёт обработчик ответа 403 FEATURE_DISABLED от любой ручки: функцию выключили
 * в OnlineConf, а фронт об этом ещё не знает.
 *
 * @param {Function} callback
 */
export function onFeatureDisabled(callback: () => void) {
    handleFeatureDisabled = callback;
}

/**
 * Обновляет сессию. Параллельные вызовы ждут один и тот же запрос.
 *
 * @returns {Promise<*>}
 */
function refreshOnce(): Promise<null> {
    refreshPromise ??= send<null>('/auth/refresh', { method: 'POST' }).finally(() => {
        refreshPromise = null;
    });

    return refreshPromise;
}

let csrfToken: string | null = null;
let csrfPromise: Promise<string> | null = null;

/**
 * Возвращает CSRF-токен. Запрашивает его, только если токена ещё нет;
 * параллельные вызовы ждут один и тот же запрос.
 *
 * @returns {Promise<string>}
 */
function getCsrfToken(): Promise<string> {
    if (csrfToken) {
        return Promise.resolve(csrfToken);
    }

    csrfPromise ??= sendOnce<CsrfResponse>('/auth/csrf')
        .then(({ csrf_token }) => {
            csrfToken = csrf_token;
            return csrf_token;
        })
        .finally(() => {
            csrfPromise = null;
        });

    return csrfPromise;
}

/**
 * @param {*} error
 * @returns {boolean} true, если бэкенд отклонил CSRF-токен.
 */
function isCsrfInvalid(error: unknown): boolean {
    return error instanceof ApiError && error.code === 'CSRF_INVALID';
}

/**
 * @param {*} error
 * @returns {boolean} true, если это ApiError со статусом 401.
 */
function isUnauthorized(error: unknown): boolean {
    return error instanceof ApiError && error.status === 401;
}

/**
 * Отправляет запрос к API. При 401 один раз обновляет сессию и повторяет запрос.
 * На 403 FEATURE_DISABLED вызывает обработчик из onFeatureDisabled и пробрасывает ошибку дальше.
 *
 * @param {string} path - Путь относительно API_URL.
 * @param {Object} [options] - Параметры запроса, как у send.
 * @returns {Promise<*>} Тело ответа.
 * @throws {ApiError}
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    try {
        return await send<T>(path, options);
    } catch (error) {
        if (error instanceof ApiError && error.code === 'FEATURE_DISABLED') {
            handleFeatureDisabled();
        }

        if (!isUnauthorized(error) || path.startsWith('/auth/')) {
            throw error;
        }
    }

    try {
        await refreshOnce();
    } catch (error) {
        if (!accountBlockedError && isUnauthorized(error)) {
            handleUnauthorized();
        }

        throw error;
    }

    return send<T>(path, options);
}

/**
 * Отправляет запрос. Если бэкенд отклонил CSRF-токен, получает новый и один раз повторяет запрос.
 *
 * @param {string} path - Путь относительно API_URL.
 * @param {Object} [options] - Параметры запроса, как у sendOnce.
 * @returns {Promise<*>} Тело ответа.
 * @throws {ApiError}
 */
async function send<T>(path: string, options: RequestOptions = {}): Promise<T> {
    try {
        return await sendOnce<T>(path, options);
    } catch (error) {
        if (!isCsrfInvalid(error)) {
            throw error;
        }
    }

    csrfToken = null;
    return sendOnce<T>(path, options);
}

/**
 * Отправляет один запрос без повторов. FormData уходит как есть, остальное тело - как JSON.
 * Ко всем запросам, кроме GET, добавляет заголовок X-CSRF-Token.
 *
 * @param {string} path - Путь относительно API_URL.
 * @param {Object} [options]
 * @param {string} [options.method='GET']
 * @param {Object<string, *>} [options.query] - Query-параметры.
 * @param {Object|FormData} [options.body] - Тело запроса.
 * @returns {Promise<*>} Тело ответа или null при статусе 204.
 * @throws {ApiError} Если ответ не 2xx.
 * @throws {NetworkError} Если ответа нет совсем.
 */
async function sendOnce<T>(
    path: string,
    { method = 'GET', query, body, idempotencyKey, signal }: RequestOptions = {},
): Promise<T> {
    const canSendWhenBlocked = path === '/auth/logout' || path === '/auth/csrf';
    if (!canSendWhenBlocked && accountBlockedError) throw accountBlockedError;

    const url = buildUrl(path, query);
    const headers: Record<string, string> = {};
    const init: RequestInit = { method, credentials: 'include', headers, signal };

    if (method !== 'GET') {
        headers['X-CSRF-Token'] = await getCsrfToken();
        if (!canSendWhenBlocked && accountBlockedError) throw accountBlockedError;
    }
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

    if (body instanceof FormData) {
        init.body = body;
    } else if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
    }

    let response: Response;
    try {
        response = await fetchApi(url, init);
    } catch (error) {
        if (!canSendWhenBlocked && accountBlockedError) throw accountBlockedError;
        throw new NetworkError(error);
    }

    const data = response.status === 204 ? null : await response.json().catch(() => null);
    if (!canSendWhenBlocked && accountBlockedError) throw accountBlockedError;

    if (!response.ok) {
        const code = data?.error?.code ?? 'UNKNOWN_ERROR';
        const error = new ApiError(
            response.status,
            code,
            data?.error?.message ?? `${method} ${url} — ${response.status}`,
            data?.error?.fields ?? null,
            code === 'INSUFFICIENT_SUPERLIKES' ? readSuperlikesBalance(data?.superlikes) : null,
        );
        if (!accountBlockedError && error.status === 403 && error.code === 'ACCOUNT_BLOCKED') {
            accountBlockedError = error;
            handleAccountBlocked();
        }
        throw error;
    }

    return data as T;
}

/**
 * Переводит кириллический домен почты в punycode, локальную часть не трогает.
 *
 * @param {string} email
 * @returns {string}
 */
function toAsciiEmail(email: string) {
    const value = email.trim().normalize('NFC');
    const atIdx = value.lastIndexOf('@');
    const domain = value.slice(atIdx + 1);

    if (atIdx === -1 || !/\P{ASCII}/u.test(domain)) {
        return value;
    }

    try {
        return `${value.slice(0, atIdx + 1)}${new URL(`http://${domain}`).hostname}`;
    } catch {
        return value;
    }
}

/**
 * Входит в аккаунт по почте и паролю.
 *
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{user_id: number, missing: string[]}>}
 */
export function login(email: string, password: string): Promise<AuthResponse> {
    return request<AuthResponse>('/auth/login', {
        method: 'POST',
        body: { email: toAsciiEmail(email), password: password.normalize('NFC') },
    });
}

/**
 * Создаёт аккаунт с пустой анкетой и открывает сессию.
 *
 * @param {string} email
 * @param {string} password
 * @returns {Promise<{user_id: number, missing: string[]}>}
 * @throws {ApiError} Со статусом 409, если почта уже занята.
 */
export function register(email: string, password: string): Promise<AuthResponse> {
    return request<AuthResponse>('/auth/register', {
        method: 'POST',
        body: { email: toAsciiEmail(email), password: password.normalize('NFC') },
    });
}

/**
 * Загружает свою анкету целиком. Незаполненные поля - null.
 *
 * @returns {Promise<Object>} Анкета с photos и missing - списком незаполненных обязательных полей.
 */
export function getProfile(): Promise<Profile> {
    return request<Profile>('/profile/me');
}

/**
 * Загружает анкету собеседника. Доступна только при мэтче.
 *
 * @param {number} userId
 * @returns {Promise<Object>} Анкета в формате карточки ленты и match_id.
 * @throws {ApiError} Со статусом 404, если мэтча нет, анкеты нет или запрошена своя анкета.
 */
export function getProfileById(userId: number): Promise<MatchedProfile> {
    return request<MatchedProfile>(`/profiles/${userId}`);
}

export function sendReport(report: SendReportRequest): Promise<null> {
    return request<null>('/report', { method: 'POST', body: report });
}

/**
 * Загружает своё местоположение.
 *
 * @returns {Promise<{location: ?{city: string, district: ?string, coordinates: Object}}>}
 *     location равен null, если местоположение не задано.
 */
export function getLocation(): Promise<LocationResponse> {
    return request<LocationResponse>('/location/me');
}

/**
 * Определяет город и район по координатам, ничего не сохраняя.
 *
 * @param {{latitude: number, longitude: number}} coordinates
 * @returns {Promise<{preview_id: string, city: string, district: ?string}>} Место для подтверждения.
 * @throws {ApiError} Со статусом 422, если место не определено или находится вне России,
 *     и со статусом 429, если исчерпан лимит геокодера.
 */
export function previewLocation(coordinates: Coordinates): Promise<LocationPreview> {
    return request<LocationPreview>('/location/me/preview', {
        method: 'POST',
        body: coordinates,
    });
}

/**
 * Сохраняет своё местоположение по результату previewLocation.
 *
 * @param {string} previewId
 * @returns {Promise<{location: {city: string, district: ?string, coordinates: Object}}>}
 * @throws {ApiError} Со статусом 410, если результат устарел.
 */
export function saveLocation(previewId: string): Promise<LocationResponse> {
    return request<LocationResponse>('/location/me', {
        method: 'PUT',
        body: { preview_id: previewId },
    });
}

/**
 * Можно ли искать города по названию. Ручки на бэкенде пока нет, поэтому поиск работает
 * только с моками.
 */
export const CITY_SEARCH_AVAILABLE = USE_MOCKS;

/**
 * Ищет города России по началу названия. Контракт предварительный: ручку ещё делают на бэкенде.
 *
 * @param query - Начало названия города.
 * @returns Подходящие города.
 * @throws {ApiError} Со статусом 400, если строка поиска пустая.
 */
export function searchCities(query: string): Promise<CitySearchResponse> {
    return request<CitySearchResponse>('/location/cities', { query: { query } });
}

/**
 * Меняет присланные поля анкеты, остальные остаются как были.
 *
 * @param {Object} fields - Поля в формате API: name, birth_date, sex, dating_goal, tags и т. д.
 * @returns {Promise<Object>} Анкета после изменения.
 */
export function updateProfile(fields: UpdateProfileRequest): Promise<Profile> {
    return request<Profile>('/profile/me', { method: 'PATCH', body: fields });
}

/**
 * Загружает фильтр ленты. Пока он не задан, бэкенд отдаёт значения по умолчанию.
 *
 * @returns {Promise<{sex: string, age_from: number, age_to: number}>}
 */
export function getSearchFilter(): Promise<SearchFilter> {
    return request<SearchFilter>('/filters/me');
}

/**
 * Задаёт фильтр ленты целиком.
 *
 * @param {Object} filter
 * @param {string} filter.sex - male, female или all.
 * @param {number} filter.age_from
 * @param {number} filter.age_to
 * @returns {Promise<Object>} Сохранённый фильтр.
 */
export function setSearchFilter(filter: SearchFilter): Promise<SearchFilter> {
    return request<SearchFilter>('/filters/me', { method: 'PUT', body: filter });
}

/**
 * Загружает одно фото в конец списка фото анкеты.
 *
 * @param {File} file
 * @returns {Promise<{photos: {id: number, url: string}[]}>} Актуальный список фото.
 */
export function uploadPhoto(file: File): Promise<PhotosResponse> {
    const form = new FormData();
    form.append('photo', file);

    return request<PhotosResponse>('/profile/me/photos', { method: 'POST', body: form });
}

/**
 * Удаляет фото анкеты.
 *
 * @param {number} photoId
 * @returns {Promise<{photos: {id: number, url: string}[]}>} Актуальный список фото.
 */
export function deletePhoto(photoId: number): Promise<PhotosResponse> {
    return request<PhotosResponse>(`/profile/me/photos/${photoId}`, { method: 'DELETE' });
}

/**
 * Задаёт порядок фото анкеты, первое становится главным.
 *
 * @param {number[]} photoIds - id всех фото анкеты, каждый ровно один раз.
 * @returns {Promise<{photos: {id: number, url: string}[]}>} Актуальный список фото.
 * @throws {ApiError} Со статусом 400, если набор id не совпадает с фото анкеты.
 */
export function reorderPhotos(photoIds: number[]): Promise<PhotosResponse> {
    return request<PhotosResponse>('/profile/me/photos/order', {
        method: 'PUT',
        body: { photo_ids: photoIds },
    });
}

/**
 * Завершает сессию на сервере.
 *
 * @returns {Promise<null>}
 */
export function logout(): Promise<null> {
    return request<null>('/auth/logout', { method: 'POST' });
}

/**
 * Загружает краткий профиль текущего пользователя.
 *
 * @returns {Promise<{user_id: number, name: ?string, age: ?number, photo_url: ?string,
 *     missing: string[]}>}
 */
export function getCurrentUser(): Promise<ProfileShort> {
    return request<ProfileShort>('/profile/me/short');
}

/**
 * Загружает настройки OnlineConf для текущего пользователя. Работает и без входа:
 * тогда все флаги false, конфиги приходят как обычно.
 *
 * @param {AbortSignal} [signal] - Чтобы прервать запрос по таймауту.
 * @returns {Promise<ClientConfig>}
 */
export function getClientConfig(signal?: AbortSignal): Promise<ClientConfig> {
    return request<ClientConfig>('/config', { signal });
}

/**
 * Загружает страницу ленты анкет.
 *
 * @param {Object} [params]
 * @param {number} [params.limit=10] - Сколько анкет вернуть.
 * @param {string} [params.cursor] - Курсор следующей страницы.
 * @returns {Promise<{items: Object[], next_cursor: string|null}>}
 */
export function getFeed({ limit = 10, cursor }: FeedParams = {}): Promise<FeedPage> {
    return request<FeedPage>('/feed', { query: { limit, cursor } });
}

export function getSuperlikesBalance(): Promise<SuperlikesBalance> {
    return request<SuperlikesBalance>('/superlikes/me');
}

/**
 * Считает стоимость суперлайков по текущему тарифу. Покупку не создаёт.
 *
 * @param {number} quantity - Количество, от 1 до 100.
 * @returns {Promise<Object>} Цена за штуку и общая сумма.
 * @throws {ApiError}
 */
export function getSuperlikesPrice(quantity: number): Promise<SuperlikesPrice> {
    return request<SuperlikesPrice>('/superlikes/price', { query: { quantity } });
}

/**
 * Загружает состояние своей покупки и текущий баланс.
 *
 * @param {number} paymentId - ID покупки из ответа создания или из адреса после оплаты.
 * @returns {Promise<Object>}
 * @throws {ApiError} Со статусом 404, если покупки нет или она чужая.
 */
export function getSuperlikesPayment(paymentId: number): Promise<SuperlikesPayment> {
    return request<SuperlikesPayment>(`/superlikes/payments/${paymentId}`);
}

/**
 * Создаёт покупку суперлайков. Если непонятно, создалась ли она, повторный вызов
 * с тем же количеством не заведёт вторую покупку.
 *
 * @param {number} quantity - Количество, от 1 до 100.
 * @returns {Promise<Object>} Покупка со ссылкой на оплату в confirmation_url,
 *     при статусе creating ссылка равна null.
 * @throws {ApiError}
 * @throws {NetworkError} Если не удалось связаться с сервером.
 */
export async function createSuperlikesPayment(quantity: number): Promise<SuperlikesPayment> {
    if (pendingPurchase?.quantity !== quantity) {
        pendingPurchase = { quantity, key: crypto.randomUUID() };
    }

    try {
        const payment = await request<SuperlikesPayment>('/superlikes/payments', {
            method: 'POST',
            body: { quantity },
            idempotencyKey: pendingPurchase.key,
        });
        // creating: ссылки на оплату ещё нет, повтор с тем же ключом продолжит создание.
        if (payment.status !== 'creating') pendingPurchase = null;
        return payment;
    } catch (error) {
        // Нет ответа или 5xx: покупка могла создаться, поэтому ключ сохраняем.
        const isUnknown =
            error instanceof NetworkError || (error instanceof ApiError && error.status >= 500);
        if (!isUnknown) pendingPurchase = null;
        throw error;
    }
}

/**
 * Загружает актуальный тест совместимости.
 *
 * @returns {Promise<Object>}
 */
export function getCurrentTest(): Promise<CompatibilityTest> {
    return request<CompatibilityTest>('/tests/current');
}

/**
 * Загружает результат теста текущего пользователя.
 *
 * @returns {Promise<Object>}
 * @throws {ApiError} Со статусом 404, если тест ещё не пройден.
 */
export function getMyTestResult(): Promise<TestResult> {
    return request<TestResult>('/tests/results/me');
}

/**
 * Отправляет ответы на тест.
 *
 * @param {number|string} testId
 * @param {{question_id: string, value: number}[]} answers
 * @returns {Promise<Object>} Результат теста.
 */
export function sendTestResults(
    testId: number | string,
    answers: TestAnswer[],
): Promise<TestResult> {
    return request<TestResult>(`/tests/${testId}/results`, {
        method: 'POST',
        body: { answers },
    });
}

export function clearPendingSwipes(): void {
    pendingSwipes.clear();
    pendingPurchase = null;
}

export async function sendSwipe(
    targetUserId: number,
    direction: SwipeAction,
): Promise<SwipeResult | null> {
    const action = SWIPE_ACTIONS[direction];
    const operationId = `${targetUserId}:${action}`;
    const options: RequestOptions = {
        method: 'POST',
        body: { target_user_id: targetUserId, action },
    };

    const operation: SwipeOperation = pendingSwipes.get(operationId) ?? {
        key: crypto.randomUUID(),
    };
    if (operation.request) return operation.request;

    pendingSwipes.set(operationId, operation);

    let outcomeUnknown = false;
    operation.request = request<SwipeResult | null>('/feed/swipe', {
        ...options,
        idempotencyKey: operation.key,
    })
        .catch((error: unknown) => {
            outcomeUnknown =
                error instanceof NetworkError || (error instanceof ApiError && error.status >= 500);
            throw error;
        })
        .finally(() => {
            operation.request = undefined;
            if (!outcomeUnknown && pendingSwipes.get(operationId) === operation) {
                pendingSwipes.delete(operationId);
            }
        });

    return operation.request;
}

/**
 * @param {Object} [params]
 * @param {number} [params.limit]
 * @param {number} [params.cursor]
 * @param {string} [params.name] - Часть имени, без значения или пустая строка - без поиска по имени.
 * @param {string} [params.sex] - male, female или all.
 * @param {number} [params.age_from]
 * @param {number} [params.age_to]
 * @returns {Promise<Object>} Страница симпатий, total считается по фильтру.
 */
export function getMatches({
    limit = 12,
    cursor,
    name,
    sex,
    age_from,
    age_to,
}: MatchesParams = {}): Promise<MatchesPage> {
    return request<MatchesPage>('/matches', {
        query: { limit, cursor, name: name || undefined, sex, age_from, age_to },
    });
}

export function sendMatchSeen(matchId: number) {
    return request(`/matches/${matchId}/seen`, {
        method: 'POST',
    });
}

export function getMeetupAvailability(matchId: number): Promise<{ can_meetup: boolean }> {
    return request<{ can_meetup: boolean }>(`/matches/${matchId}/meetup-availability`);
}

export function getChatSummary(): Promise<ChatSummary> {
    return request<ChatSummary>('/chats/summary');
}

export function getChats(): Promise<ChatsResponse> {
    return request<ChatsResponse>('/chats');
}

export function getChatDetails(chatId: string): Promise<ChatDetails> {
    return request<ChatDetails>(`/chats/${encodeURIComponent(chatId)}`);
}

export function sendChatSeen(chatId: string): Promise<void> {
    return request<void>(`/chats/${encodeURIComponent(chatId)}/seen`, { method: 'POST' });
}

export function getChatMessages(
    chatId: string,
    { limit, before_seq, after_seq }: ChatMessagesParams = {},
): Promise<ChatMessagesPage> {
    return request<ChatMessagesPage>(`/chats/${encodeURIComponent(chatId)}/messages`, {
        query: { limit, before_seq, after_seq },
    });
}

export function getChatMedia(chatId: string, messageId: string): Promise<void> {
    return request<void>(
        `/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}/media`,
    );
}

export function resolveChatMediaUrl(url: string): string {
    try {
        const apiUrl = new URL(API_URL || '/', location.origin);
        return new URL(url, apiUrl).href;
    } catch {
        return url;
    }
}

export function sendChatMedia(
    chatId: string,
    file: Blob,
    type: 'voice' | 'video_note',
    clientMessageId: string,
): Promise<ChatMessage> {
    const form = new FormData();
    form.append('file', file);
    form.append('type', type);
    form.append('client_message_id', clientMessageId);

    return request<ChatMessage>(`/chats/${encodeURIComponent(chatId)}/messages/media`, {
        method: 'POST',
        body: form,
    });
}

export function createPlaceSearch({ matchId, city }: PlaceSearchParams): Promise<EventsPage> {
    return request<EventsPage>(`/matches/${matchId}/search-places`, {
        method: 'POST',
        body: { city },
    });
}

export function getPlaceSearch({ matchId, searchId }: PlaceSearchStateParams): Promise<EventsPage> {
    return request<EventsPage>(`/matches/${matchId}/place-searches/${searchId}`);
}

export function sendPlaceSearchResults({
    matchId,
    searchId,
    likedEventIds,
}: PlaceSearchResultParams): Promise<EventsPage> {
    return request<EventsPage>(`/matches/${matchId}/place-searches/${searchId}/results`, {
        method: 'POST',
        body: { liked_event_ids: likedEventIds },
    });
}
