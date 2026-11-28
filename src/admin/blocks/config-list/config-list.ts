import { pillTemplate } from '../../../blocks/pill/pill.js';
import type { AccentColor } from '../../../colors.js';
import { getAllElements, getElement } from '../../../utils/dom.js';
import type { ConfigListItem } from '../../api/admin-api.types.js';
import resultsHbs from './__results/config-list__results.hbs';
import scopesHbs from './__scopes/config-list__scopes.hbs';
import configListHbs from './config-list.hbs';

const dateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'short', timeStyle: 'short' });

function listPill(text: string, color: AccentColor | 'muted'): string {
    return pillTemplate({
        icon: null,
        text,
        size: 'xs',
        color: color === 'muted' ? 'lilac' : color,
        mix: color === 'muted' ? 'config-list__pill config-list__pill_muted' : 'config-list__pill',
    });
}

function flagPill(value: boolean, percent: number | null): string {
    if (!value) return listPill('Выключен', 'muted');
    if (percent === null) return listPill('Включён', 'mint');
    if (percent === 100) return listPill('Всем', 'mint');
    return listPill(`${percent}%`, percent === 0 ? 'muted' : 'sun');
}

function configRow(item: ConfigListItem) {
    const isFlag = item.kind === 'flag';

    return {
        key: item.key,
        description: item.description,
        typePill: isFlag ? listPill('флаг', 'lilac') : listPill(item.value_type, 'sky'),
        value: isFlag ? '' : JSON.stringify(item.value),
        flagPill: isFlag ? flagPill(item.value === true, item.rollout_percent) : '',
        rollout: isFlag && item.value === true ? item.rollout_percent : null,
        visibilityPill: item.client_visible ? listPill('да', 'mint') : listPill('нет', 'muted'),
        updatedAt: item.updated_at,
        updatedLabel: dateFormat.format(new Date(item.updated_at)),
        updatedBy: item.updated_by.email,
    };
}

/**
 * Монтирует список и возвращает функцию обновления его записей.
 *
 * @param root - Контейнер блока.
 * @param scopes - Доступные скоупы.
 * @param onCreate - Открывает создание настройки в выбранном скоупе.
 * @returns Функция замены записей с сохранением поискового запроса и доступного скоупа.
 */
export function initConfigList(
    root: HTMLElement,
    scopes: readonly string[],
    onCreate: (scope: string) => void,
): (items: readonly ConfigListItem[]) => void {
    root.innerHTML = configListHbs();

    const searchForm = getElement<HTMLFormElement>(root, '.config-list__search');
    const search = getElement<HTMLInputElement>(searchForm, '.config-list__query');
    const scopeGroup = getElement(root, '.config-list__scopes');
    const results = getElement(root, '.config-list__results');
    const create = getElement<HTMLButtonElement>(root, '.config-list__create');
    let items: readonly ConfigListItem[] = [];
    let query = '';
    let selectedScope = '';

    function renderResults(): void {
        const rows = items
            .filter(
                (item) =>
                    (!selectedScope || item.scope === selectedScope) &&
                    item.key.toLowerCase().includes(query),
            )
            .map(configRow);

        results.innerHTML = resultsHbs({
            rows,
            emptyMessage: items.length ? 'Настройки не найдены' : 'Настроек пока нет',
        });
    }

    searchForm.addEventListener('submit', (event) => {
        event.preventDefault();
        query = search.value.trim().toLowerCase();
        renderResults();
    });

    search.addEventListener('input', () => {
        if (search.value !== '' || query === '') return;
        query = '';
        renderResults();
    });

    scopeGroup.addEventListener('click', (event) => {
        if (!(event.target instanceof Element)) return;
        const tab = event.target.closest<HTMLButtonElement>('.config-list__scope');
        if (!tab) return;

        selectedScope = tab.dataset.scope ?? '';
        for (const button of getAllElements<HTMLButtonElement>(scopeGroup, '.config-list__scope')) {
            button.setAttribute('aria-pressed', String(button === tab));
        }
        renderResults();
    });

    create.addEventListener('click', () => onCreate(selectedScope));

    return (nextItems) => {
        items = nextItems;
        const counts = new Map<string, number>(scopes.map((scope) => [scope, 0]));
        for (const item of items) {
            counts.set(item.scope, (counts.get(item.scope) ?? 0) + 1);
        }
        if (!counts.has(selectedScope)) selectedScope = '';

        const tabs = Array.from(counts, ([scope, count]) => ({
            scope,
            label: scope,
            count,
            selected: scope === selectedScope,
        }));
        tabs.unshift({
            scope: '',
            label: 'Все',
            count: items.length,
            selected: selectedScope === '',
        });
        scopeGroup.innerHTML = scopesHbs({ tabs });
        renderResults();
    };
}
