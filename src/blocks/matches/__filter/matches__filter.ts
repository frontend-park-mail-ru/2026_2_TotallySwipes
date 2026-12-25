import {
    searchFilterTemplate,
    fillSearchFilter,
    readSearchFilter,
} from '../../search-filter/search-filter.js';
import { formFieldTemplate, setFormFieldError } from '../../form-field/form-field.js';
import { validateOptionalSearchAge } from '../../../validation.js';
import type { MatchesParams, SearchSex } from '../../../api/api.types.js';
import { getElement } from '../../../utils/dom.js';
import matchesFilterHbs from './matches__filter.hbs';

/**
 * Условия поиска по симпатиям. Незаданное условие в запрос не попадает.
 */
/** Мобилка, как `$breakpoint-mobile` в variables.scss: только там панель - шторка. */
const MOBILE_MEDIA = '(max-width: 820px)';
/** Шторка закрывается, если её утянули вниз больше чем на эту долю высоты. */
const CLOSE_DISTANCE_RATIO = 1 / 3;
/** Или если отпустили после быстрого свайпа вниз быстрее этого, px/мс. */
const CLOSE_VELOCITY = 0.5;
/** Время, за которое шторка уезжает вниз или возвращается на место, мс. */
const SETTLE_MS = 200;

export type MatchesFilter = Pick<MatchesParams, 'name' | 'sex' | 'age_from' | 'age_to'>;

export interface MatchesFilterParams {
    onApply: (filter: MatchesFilter) => void;
}

/**
 * @returns {string} HTML-строку кнопки "Поиск и фильтры" и скрытой панели с формой.
 */
export function matchesFilterTemplate(): string {
    return matchesFilterHbs({
        name: formFieldTemplate({
            id: 'matches-filter-name',
            name: 'name',
            type: 'text',
            label: 'Имя',
            placeholder: 'Введите имя',
            autocomplete: 'off',
        }),
        searchFilter: searchFilterTemplate('matches-filter'),
    });
}

/**
 * Включает кнопку: открывает панель и сообщает странице об условиях поиска.
 * В отличие от фильтра ленты, все поля необязательны, а условия нигде не сохраняются.
 *
 * @param {HTMLElement} root - Элемент, внутри которого отрисован matchesFilterTemplate.
 * @param {Object} params
 * @param {function(MatchesFilter): void} params.onApply - Вызывается по "Показать симпатии"
 *     с условиями поиска и по "Сбросить" с пустым объектом.
 * @returns Сброс поиска из заглушки и закрытие панели при уходе со страницы.
 */
export function initMatchesFilter(root: HTMLElement, { onApply }: MatchesFilterParams) {
    const filterElement = getElement(root, '.matches__filter');
    const button = getElement<HTMLButtonElement>(filterElement, '.matches__filter-button');
    const form = getElement<HTMLFormElement>(filterElement, '.matches__filter-panel');
    const topElement = getElement(form, '.matches__filter-top');
    const closeButton = getElement<HTMLButtonElement>(form, '.matches__filter-close');
    const resetButton = getElement<HTMLButtonElement>(form, '.matches__filter-reset');
    const submitButton = getElement<HTMLButtonElement>(form, '.matches__filter-submit');
    const nameInput = form.elements.namedItem('name') as HTMLInputElement;
    const ageFromInput = form.elements.namedItem('ageFrom') as HTMLInputElement;

    function updateValidity() {
        const { ageFrom, ageTo } = readSearchFilter(form);
        const error = validateOptionalSearchAge(ageFrom, ageTo);

        setFormFieldError(ageFromInput, error);
        submitButton.disabled = error !== null;
    }

    /**
     * @returns {MatchesFilter} Заполненные условия, пустые поля пропускаются.
     */
    function readFilter(): MatchesFilter {
        const { sex, ageFrom, ageTo } = readSearchFilter(form);
        const filter: MatchesFilter = {};
        const name = nameInput.value.trim();

        if (name) filter.name = name;
        if (sex) filter.sex = sex as SearchSex;
        if (ageFrom) filter.age_from = Number(ageFrom);
        if (ageTo) filter.age_to = Number(ageTo);

        return filter;
    }

    function onDocumentClick(event: MouseEvent) {
        if (!filterElement.contains(event.target as Node)) {
            close();
        }
    }

    function onDocumentKeydown(event: KeyboardEvent) {
        if (event.key === 'Escape') {
            close();
            button.focus({ preventScroll: true });
        }
    }

    function open() {
        form.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        document.addEventListener('click', onDocumentClick);
        document.addEventListener('keydown', onDocumentKeydown);
    }

    function close() {
        if (settleTimer !== null) {
            clearTimeout(settleTimer);
            settleTimer = null;
        }
        resetDrag();
        if (form.contains(document.activeElement)) button.focus({ preventScroll: true });
        form.hidden = true;
        button.setAttribute('aria-expanded', 'false');
        document.removeEventListener('click', onDocumentClick);
        document.removeEventListener('keydown', onDocumentKeydown);
    }

    button.addEventListener('click', () => {
        if (form.hidden) {
            open();
        } else {
            close();
        }
    });

    /**
     * Возвращает шторке исходное положение без анимации.
     */
    function resetDrag() {
        form.style.transition = '';
        form.style.transform = '';
    }

    let drag: {
        pointerId: number;
        startY: number;
        lastY: number;
        lastTime: number;
        speed: number;
    } | null = null;
    let settleTimer: number | null = null;

    /**
     * Доезжает шторкой до конца: вниз с закрытием или обратно на место.
     *
     * @param {boolean} isClosing
     */
    function settle(isClosing: boolean) {
        form.style.transition = `transform ${SETTLE_MS}ms ease-out`;
        form.style.transform = isClosing ? 'translateY(100%)' : '';
        settleTimer = window.setTimeout(() => {
            settleTimer = null;
            if (isClosing) {
                close();
            } else {
                resetDrag();
            }
        }, SETTLE_MS);
    }

    topElement.addEventListener('pointerdown', (event) => {
        const isButton = event.target instanceof Element && event.target.closest('button');

        if (drag || isButton || !matchMedia(MOBILE_MEDIA).matches) return;

        if (settleTimer !== null) {
            clearTimeout(settleTimer);
            settleTimer = null;
        }

        topElement.setPointerCapture(event.pointerId);
        form.style.transition = 'none';
        drag = {
            pointerId: event.pointerId,
            startY: event.clientY,
            lastY: event.clientY,
            lastTime: event.timeStamp,
            speed: 0,
        };
    });

    topElement.addEventListener('pointermove', (event) => {
        if (!drag || event.pointerId !== drag.pointerId) return;

        const elapsed = event.timeStamp - drag.lastTime;

        if (elapsed > 0) {
            drag.speed = (event.clientY - drag.lastY) / elapsed;
        }
        drag.lastY = event.clientY;
        drag.lastTime = event.timeStamp;
        form.style.transform = `translateY(${Math.max(0, event.clientY - drag.startY)}px)`;
    });

    function endDrag(event: PointerEvent) {
        if (!drag || event.pointerId !== drag.pointerId) return;

        const distance = Math.max(0, event.clientY - drag.startY);
        const isClosing =
            distance > form.offsetHeight * CLOSE_DISTANCE_RATIO ||
            (drag.speed > CLOSE_VELOCITY && distance > 0);

        drag = null;
        settle(isClosing);
    }

    topElement.addEventListener('pointerup', endDrag);
    topElement.addEventListener('pointercancel', endDrag);

    closeButton.addEventListener('click', close);

    form.addEventListener('input', updateValidity);

    function reset() {
        nameInput.value = '';
        fillSearchFilter(form, {});
        updateValidity();
        close();
        onApply({});
    }

    resetButton.addEventListener('click', reset);

    form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (submitButton.disabled) return;

        close();
        onApply(readFilter());
    });

    fillSearchFilter(form, {});

    return { reset, close };
}
