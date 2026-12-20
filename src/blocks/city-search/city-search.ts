import { searchCities } from '../../api/api.js';
import type { CitySuggestion } from '../../api/api.types.js';
import { getElement } from '../../utils/dom.js';
import citySearchHbs from './city-search.hbs';

const MIN_QUERY_LENGTH = 2;
const SEARCH_DELAY_MS = 300;

const SEARCHING_TEXT = 'Ищем...';
const NOTHING_FOUND_TEXT = 'Ничего не нашли. Проверьте название.';
const SEARCH_ERROR = 'Не удалось загрузить города. Попробуйте ещё раз.';

const ACTIVE_OPTION_CLASS = 'city-search__option_active';

/**
 * Рендерит поле "Поиск по городам" с подсказками. Начинает работать после {@link initCitySearch}.
 *
 * @returns HTML-строка поля.
 */
export function citySearchTemplate(): string {
    return citySearchHbs();
}

/**
 * Параметры поля "Поиск по городам".
 */
export interface CitySearchOptions {
    /** Вызывается, когда пользователь выбрал город из подсказок. */
    onSelect: (city: CitySuggestion) => void;
}

/**
 * Управление полем "Поиск по городам".
 */
export interface CitySearch {
    /** Блокирует поле и закрывает список или снимает блокировку. */
    setDisabled(disabled: boolean): void;
    /** Стирает введённый текст и закрывает список. */
    clear(): void;
}

/**
 * Включает поле "Поиск по городам": после ввода хотя бы двух букв ищет города и показывает их списком.
 * Город выбирается мышью или клавиатурой: стрелки двигают выделение, Enter выбирает,
 * Esc закрывает список.
 *
 * @param root - Поле из {@link citySearchTemplate}.
 * @param options - Параметры поля.
 * @returns Управление полем.
 */
export function initCitySearch(root: HTMLElement, { onSelect }: CitySearchOptions): CitySearch {
    const input = getElement<HTMLInputElement>(root, '.city-search__input');
    const popup = getElement(root, '.city-search__popup');
    const list = getElement(root, '.city-search__list');
    const message = getElement(root, '.city-search__message');

    let cities: CitySuggestion[] = [];
    let activeIndex = -1;
    let timerId: number | undefined;
    // Номер последнего поиска: ответы на более старые запросы отбрасываются.
    let searchId = 0;

    input.addEventListener('input', scheduleSearch);
    input.addEventListener('keydown', handleKeydown);
    input.addEventListener('blur', close);
    // Иначе нажатие на подсказку уводит фокус из поля, и список закрывается раньше, чем сработает click.
    popup.addEventListener('mousedown', (event) => event.preventDefault());
    list.addEventListener('click', handleOptionClick);

    return {
        setDisabled(disabled) {
            input.disabled = disabled;
            if (disabled) close();
        },
        clear() {
            input.value = '';
            close();
        },
    };

    /**
     * Запускает поиск с задержкой, чтобы не отправлять запрос на каждую букву.
     */
    function scheduleSearch() {
        window.clearTimeout(timerId);
        searchId += 1;

        const query = input.value.trim();
        if (query.length < MIN_QUERY_LENGTH) {
            close();
            return;
        }

        showMessage(SEARCHING_TEXT);
        timerId = window.setTimeout(() => search(query), SEARCH_DELAY_MS);
    }

    /**
     * @param query - Начало названия города.
     */
    async function search(query: string) {
        const id = searchId;

        try {
            const response = await searchCities(query);
            if (id !== searchId || !root.isConnected) return;

            showCities(response.cities);
        } catch (error) {
            console.error('Не удалось найти города:', error);
            if (id !== searchId || !root.isConnected) return;

            showMessage(SEARCH_ERROR, true);
        }
    }

    /**
     * @param found - Найденные города. Пустой массив показывает "Ничего не нашли".
     */
    function showCities(found: CitySuggestion[]) {
        setActive(-1);
        cities = found;
        list.replaceChildren(...found.map(createOption));

        if (found.length === 0) {
            showMessage(NOTHING_FOUND_TEXT);
            return;
        }

        message.textContent = '';
        open();
    }

    /**
     * Показывает в списке сообщение вместо городов.
     *
     * @param text - Текст сообщения.
     * @param isError - Показать как ошибку.
     */
    function showMessage(text: string, isError = false) {
        setActive(-1);
        cities = [];
        list.replaceChildren();
        message.textContent = text;
        message.classList.toggle('city-search__message_error', isError);
        open();
    }

    /**
     * @param city - Город.
     * @param index - Номер города в списке.
     * @returns Элемент подсказки.
     */
    function createOption(city: CitySuggestion, index: number): HTMLLIElement {
        const option = document.createElement('li');
        option.className = 'city-search__option';
        option.id = `city-search-option-${index}`;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        option.dataset.index = String(index);

        const name = document.createElement('span');
        name.className = 'city-search__name';
        name.textContent = city.name;
        option.append(name);

        if (city.region) {
            const region = document.createElement('span');
            region.className = 'city-search__region';
            region.textContent = city.region;
            option.append(region);
        }

        return option;
    }

    function open() {
        popup.hidden = false;
        // Без городов (идёт поиск или ничего не нашли) выбирать нечего.
        input.setAttribute('aria-expanded', String(cities.length > 0));
    }

    function close() {
        window.clearTimeout(timerId);
        searchId += 1;
        popup.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        setActive(-1);
    }

    /**
     * Выделяет подсказку и прокручивает к ней список. Фокус остаётся в поле, поэтому скринридер
     * узнаёт о выделенной подсказке из aria-activedescendant.
     *
     * @param index - Номер подсказки. -1 снимает выделение.
     */
    function setActive(index: number) {
        const options = list.children;

        options[activeIndex]?.classList.remove(ACTIVE_OPTION_CLASS);
        options[activeIndex]?.setAttribute('aria-selected', 'false');
        activeIndex = index;

        const option = options[index];
        if (!option) {
            input.removeAttribute('aria-activedescendant');
            return;
        }

        option.classList.add(ACTIVE_OPTION_CLASS);
        option.setAttribute('aria-selected', 'true');
        input.setAttribute('aria-activedescendant', option.id);
        option.scrollIntoView({ block: 'nearest' });
    }

    /**
     * @param index - Номер выбранной подсказки.
     */
    function select(index: number) {
        const city = cities[index];
        if (!city) return;

        input.value = city.name;
        close();
        onSelect(city);
    }

    function handleKeydown(event: KeyboardEvent) {
        if (event.key === 'Escape' && !popup.hidden) {
            event.preventDefault();
            close();
            return;
        }

        if (popup.hidden || cities.length === 0) return;

        if (event.key === 'ArrowDown') {
            event.preventDefault();
            setActive((activeIndex + 1) % cities.length);
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActive(activeIndex <= 0 ? cities.length - 1 : activeIndex - 1);
        } else if (event.key === 'Enter' && activeIndex >= 0) {
            event.preventDefault();
            select(activeIndex);
        }
    }

    function handleOptionClick(event: MouseEvent) {
        const option = (event.target as Element).closest<HTMLElement>('.city-search__option');
        if (!option) return;

        select(Number(option.dataset.index));
    }
}
