import {
    ApiError,
    CITY_SEARCH_AVAILABLE,
    getLocation,
    previewLocation,
    saveLocation,
} from '../../api/api.js';
import type {
    CitySuggestion,
    Coordinates,
    LocationPreview,
    UserLocation,
} from '../../api/api.types.js';
import { isProfileMapEnabled } from '../../feature-flags.js';
import { createPickMap, loadMaps, type PickMap, type PickMarkerIcon } from '../../maps/pick-map.js';
import { subscribeToRuntimeConfig } from '../../runtime-config.js';
import { getElement } from '../../utils/dom.js';
import { citySearchTemplate, initCitySearch } from '../city-search/city-search.js';
import { setFormFieldError } from '../form-field/form-field.js';
import profileLocationHbs from './profile-location.hbs';

const DEFAULT_CENTER: Coordinates = { latitude: 55.7558, longitude: 37.6173 };
const DEFAULT_ZOOM = 10;
const SAVED_ZOOM = 12;
const LOCATED_ZOOM = 13;
const CITY_ZOOM = 11;

// Булавка 30x33: остриё в 15 пикселях от левого края и в 31,5 от верхнего.
const MARKER_ICON: PickMarkerIcon = {
    url: '/icons/map-marker.svg',
    size: [30, 33],
    anchor: [15, 31.5],
    className: 'profile-location__marker',
};

const GEOLOCATION_OPTIONS: PositionOptions = { timeout: 10000 };

const NOT_SET_TEXT = 'Местоположение не задано';
const LOCATING_TEXT = 'Ждём геопозицию от браузера…';
const PREVIEW_TEXT = 'Определяем местоположение...';
const SAVING_TEXT = 'Сохраняем местоположение...';

const PREVIEW_ERROR =
    'Не удалось определить местоположение. Проверьте соединение и попробуйте ещё раз.';
const SAVE_ERROR =
    'Не удалось сохранить местоположение. Проверьте соединение и попробуйте ещё раз.';
const LOAD_ERROR = 'Не удалось загрузить местоположение. Обновите страницу.';
const GEOLOCATION_FAILED = 'Не удалось определить ваше положение.';
const GEOLOCATION_UNSUPPORTED = 'Браузер не умеет определять геопозицию.';
const GEOLOCATION_INSECURE = 'Геолокация доступна на защищённой странице. Откройте сайт по HTTPS.';
const GEOLOCATION_ERRORS: Partial<Record<number, string>> = {
    1: 'Нет доступа к геопозиции. Проверьте разрешения сайта в браузере.',
    2: 'Браузер не смог получить геопозицию устройства.',
    3: 'Браузер не успел определить геопозицию. Попробуйте ещё раз.',
};

/**
 * Место, которое ещё не сохранено -- результат определения по выбранной точке.
 */
interface PendingLocation {
    preview: LocationPreview;
    coordinates: Coordinates;
}

/**
 * Рендерит блок "Геолокация": карточку с поиском города, картой, определением места
 * и его подтверждением. Поиск города показывается, только если он доступен.
 * Начинает работать после {@link initProfileLocation}.
 *
 * @returns HTML-строка карточки.
 */
export function profileLocationTemplate(): string {
    return profileLocationHbs({ citySearch: CITY_SEARCH_AVAILABLE ? citySearchTemplate() : '' });
}

/**
 * Параметры блока "Геолокация".
 */
export interface ProfileLocationOptions {
    /** Вызывается после того, как новое местоположение сохранено. */
    onSaved?: () => void;
}

/**
 * @param place - Город и район.
 * @returns Текст "город, район" или только город, если района нет.
 */
function formatPlace({ city, district }: { city: string; district: string | null }): string {
    return district ? `${city}, ${district}` : city;
}

/**
 * Возвращает текст ошибки: сообщение бэкенда для ошибок 4xx, иначе общий.
 *
 * @param error - Ошибка запроса.
 * @param fallback - Текст для сетевых сбоев и ошибок 5xx.
 * @returns Текст ошибки для пользователя.
 */
function errorMessage(error: unknown, fallback: string): string {
    return error instanceof ApiError && error.status < 500 ? error.message : fallback;
}

/**
 * @returns Текущая геопозиция устройства.
 * @throws {GeolocationPositionError} Если доступ запрещён или позицию определить не удалось.
 */
function getCurrentCoordinates(): Promise<Coordinates> {
    return new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
            ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
            reject,
            GEOLOCATION_OPTIONS,
        );
    });
}

/**
 * Включает блок "Геолокация". Место меняется в два шага:
 * по выбранной на карте точке (по геопозиции устройства или по центру найденного города)
 * определяются город и район, которые сохраняются только после подтверждения. Если карта не загрузилась, остаётся
 * определение по геопозиции.
 *
 * @param root - Карточка из {@link profileLocationTemplate}.
 * @param options - Параметры блока.
 * @returns Очистка карты и подписки при выходе из профиля.
 */
export function initProfileLocation(root: HTMLElement, { onSaved }: ProfileLocationOptions) {
    const mapElement = getElement(root, '.profile-location__map');
    const locateButton = getElement<HTMLButtonElement>(root, '.profile-location__locate');
    const text = getElement(root, '.profile-location__text');
    const confirmBox = getElement(root, '.profile-location__confirm');
    const okButton = getElement<HTMLButtonElement>(root, '.profile-location__ok');
    const cancelButton = getElement<HTMLButtonElement>(root, '.profile-location__cancel');
    const citySearch = CITY_SEARCH_AVAILABLE
        ? initCitySearch(getElement(root, '.city-search'), { onSelect: chooseCity })
        : null;

    let saved: UserLocation | null = null;
    let pending: PendingLocation | null = null;
    // Пока идёт запрос, здесь его описание для строки с местом. Новое действие начать нельзя.
    let busyText: string | null = null;
    let map: PickMap | null = null;
    let isMapLoading = false;

    render();

    const locationReady = getLocation()
        .then(({ location }) => {
            saved = location;
        })
        .catch((error) => {
            console.error('Не удалось загрузить местоположение:', error);
            showError(LOAD_ERROR);
        })
        .finally(() => {
            if (root.isConnected) render();
        });

    locateButton.addEventListener('click', locate);
    okButton.addEventListener('click', confirm);
    cancelButton.addEventListener('click', cancel);

    const unsubscribe = subscribeToRuntimeConfig(syncMap);
    syncMap();

    function syncMap() {
        const enabled = isProfileMapEnabled();
        if (mapElement.hidden === !enabled) return;

        mapElement.hidden = !enabled;
        locateButton.classList.toggle('profile-location__locate_on-map', enabled);
        if (enabled) {
            mapElement.textContent = 'Карта';
            void initMap();
        } else {
            map?.remove();
            map = null;
        }
    }

    async function initMap() {
        await locationReady;
        if (!root.isConnected || mapElement.hidden || map || isMapLoading) return;

        isMapLoading = true;
        try {
            const maps = await loadMaps();
            if (!root.isConnected || mapElement.hidden) return;

            const point = pending?.coordinates ?? saved?.coordinates;
            mapElement.textContent = '';
            map = createPickMap(maps, mapElement, {
                center: point ?? DEFAULT_CENTER,
                zoom: point ? SAVED_ZOOM : DEFAULT_ZOOM,
                onPick: pick,
                markerIcon: MARKER_ICON,
            });
            if (point) map.setPoint(point);
        } catch (error) {
            if (!root.isConnected || mapElement.hidden) return;

            console.error('Не удалось показать карту:', error);
            mapElement.textContent = 'Карта недоступна';
        } finally {
            isMapLoading = false;
        }
    }

    /**
     * Показывает место, ход запроса и кнопки подтверждения по текущему состоянию.
     */
    function render() {
        const place = pending?.preview ?? saved;

        text.textContent = busyText ?? (place ? formatPlace(place) : NOT_SET_TEXT);
        confirmBox.hidden = pending === null;
        locateButton.disabled = busyText !== null;
        okButton.disabled = busyText !== null;
        cancelButton.disabled = busyText !== null;
        citySearch?.setDisabled(busyText !== null);
    }

    /**
     * @param message - Текст ошибки под картой. `null` убирает ошибку.
     */
    function showError(message: string | null) {
        setFormFieldError(locateButton, message);
    }

    /**
     * Возвращает маркер на сохранённое место или убирает его, если места нет.
     */
    function restoreMarker() {
        if (saved) {
            map?.setPoint(saved.coordinates);
        } else {
            map?.clearPoint();
        }
    }

    /**
     * Начинает определение места по точке, выбранной на карте.
     *
     * @param coordinates - Выбранная точка.
     */
    function pick(coordinates: Coordinates) {
        if (busyText !== null) return;

        citySearch?.clear();
        busyText = PREVIEW_TEXT;
        requestPreview(coordinates);
    }

    /**
     * Переносит карту к найденному городу и начинает определение места по его центру.
     *
     * @param city - Город из подсказок.
     */
    function chooseCity(city: CitySuggestion) {
        if (busyText !== null) return;

        map?.focus(city.coordinates, CITY_ZOOM);
        busyText = PREVIEW_TEXT;
        requestPreview(city.coordinates);
    }

    /**
     * Определяет место по геопозиции устройства.
     */
    async function locate() {
        if (busyText !== null) return;

        if (!window.isSecureContext) {
            showError(GEOLOCATION_INSECURE);
            return;
        }

        if (!navigator.geolocation) {
            showError(GEOLOCATION_UNSUPPORTED);
            return;
        }

        citySearch?.clear();
        busyText = LOCATING_TEXT;
        pending = null;
        showError(null);
        render();

        try {
            const coordinates = await getCurrentCoordinates();
            if (!root.isConnected) return;

            busyText = PREVIEW_TEXT;
            map?.focus(coordinates, LOCATED_ZOOM);
            await requestPreview(coordinates);
        } catch (error) {
            if (!root.isConnected) return;

            const code = (error as Partial<GeolocationPositionError> | null | undefined)?.code;
            const message = code === undefined ? undefined : GEOLOCATION_ERRORS[code];

            busyText = null;
            restoreMarker();
            showError(message ?? GEOLOCATION_FAILED);
            render();
        }
    }

    /**
     * Запрашивает у бэкенда город и район точки. Вызывается, когда busyText уже выставлен.
     *
     * @param coordinates - Точка.
     */
    async function requestPreview(coordinates: Coordinates) {
        pending = null;
        showError(null);
        map?.setPoint(coordinates);
        render();

        try {
            const preview = await previewLocation(coordinates);
            if (!root.isConnected) return;

            pending = { preview, coordinates };
        } catch (error) {
            console.error('Не удалось определить местоположение:', error);
            if (!root.isConnected) return;

            showError(errorMessage(error, PREVIEW_ERROR));
            restoreMarker();
        }

        busyText = null;
        render();
    }

    /**
     * Сохраняет определённое место. Если результат устарел или бэкенд его отклонил,
     * выбор сбрасывается, а при сетевом сбое остаётся, чтобы можно было повторить.
     */
    async function confirm() {
        if (!pending || busyText !== null) return;

        busyText = SAVING_TEXT;
        showError(null);
        render();

        try {
            const { location } = await saveLocation(pending.preview.preview_id);
            if (!root.isConnected) return;

            saved = location;
            pending = null;
            restoreMarker();
            onSaved?.();
        } catch (error) {
            console.error('Не удалось сохранить местоположение:', error);
            if (!root.isConnected) return;

            showError(errorMessage(error, SAVE_ERROR));

            if (error instanceof ApiError && error.status < 500) {
                pending = null;
                restoreMarker();
            }
        }

        busyText = null;
        render();
    }

    /**
     * Отказывается от определённого места и возвращает сохранённое.
     */
    function cancel() {
        if (busyText !== null) return;

        pending = null;
        citySearch?.clear();
        showError(null);
        restoreMarker();
        map?.focus(saved?.coordinates ?? DEFAULT_CENTER, saved ? SAVED_ZOOM : DEFAULT_ZOOM);
        render();
    }

    return () => {
        unsubscribe();
        map?.remove();
    };
}
