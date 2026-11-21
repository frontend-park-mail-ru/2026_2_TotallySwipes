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
 * @returns {{reset: function(): void}} reset - Сбрасывает поиск снаружи, например из заглушки
 *     "Никого не нашли": так же, как кнопка "Сбросить".
 */
export function initMatchesFilter(root: HTMLElement, { onApply }: MatchesFilterParams) {
    const filterElement = getElement(root, '.matches__filter');
    const button = getElement<HTMLButtonElement>(filterElement, '.matches__filter-button');
    const form = getElement<HTMLFormElement>(filterElement, '.matches__filter-panel');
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
            button.focus();
        }
    }

    function open() {
        form.hidden = false;
        document.addEventListener('click', onDocumentClick);
        document.addEventListener('keydown', onDocumentKeydown);
    }

    function close() {
        form.hidden = true;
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

    closeButton.addEventListener('click', () => {
        close();
        button.focus();
    });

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

    return { reset };
}
