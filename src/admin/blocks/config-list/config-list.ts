import { pillTemplate } from '../../../blocks/pill/pill.js';
import type { AccentColor } from '../../../colors.js';
import { getElement } from '../../../utils/dom.js';
import type { Config } from '../../api/admin-api.types.js';
import resultsHbs from './__results/config-list__results.hbs';
import scopesHbs from './__scopes/config-list__scopes.hbs';
import configListHbs from './config-list.hbs';

const dateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'short', timeStyle: 'short' });
const FILTERS_KEY = 'admin-config-list-filters';

function loadFilters(): URLSearchParams {
    try {
        return new URLSearchParams(sessionStorage.getItem(FILTERS_KEY) ?? '');
    } catch {
        return new URLSearchParams();
    }
}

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

function configRow(item: Config) {
    const isFlag = item.kind === 'flag';

    return {
        key: item.key,
        href: `/admin/configs/${item.id}`,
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

/** Возвращает функцию обновления списка с сохранением поиска и доступного скоупа. */
export function initConfigList(
    root: HTMLElement,
    scopes: readonly string[],
    onCreate: (scope: string) => void,
): (items: readonly Config[]) => void {
    root.innerHTML = configListHbs();

    const searchForm = getElement<HTMLFormElement>(root, '.config-list__search');
    const search = getElement<HTMLInputElement>(searchForm, '.config-list__query');
    const scopeSelect = getElement<HTMLSelectElement>(root, '.config-list__scopes');
    const results = getElement(root, '.config-list__results');
    const create = getElement<HTMLButtonElement>(root, '.config-list__create');
    const filters = loadFilters();
    let items: readonly Config[] = [];
    let query = filters.get('q') ?? '';
    let selectedScope = filters.get('scope') ?? '';
    search.value = query;

    function saveFilters(): void {
        try {
            sessionStorage.setItem(
                FILTERS_KEY,
                new URLSearchParams({ q: query, scope: selectedScope }).toString(),
            );
        } catch {
            return;
        }
    }

    function renderResults(): void {
        const normalizedQuery = query.toLowerCase();
        const rows = items
            .filter(
                (item) =>
                    (!selectedScope || item.scope === selectedScope) &&
                    item.key.toLowerCase().includes(normalizedQuery),
            )
            .map(configRow);

        results.innerHTML = resultsHbs({
            rows,
            emptyMessage: items.length ? 'Настройки не найдены' : 'Настроек пока нет',
        });
    }

    searchForm.addEventListener('submit', (event) => {
        event.preventDefault();
        query = search.value.trim();
        saveFilters();
        renderResults();
    });

    search.addEventListener('input', () => {
        if (search.value !== '' || query === '') return;
        query = '';
        saveFilters();
        renderResults();
    });

    scopeSelect.addEventListener('change', () => {
        selectedScope = scopeSelect.value;
        saveFilters();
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

        const options = Array.from(counts, ([scope, count]) => ({
            scope,
            label: scope,
            count,
            selected: scope === selectedScope,
        }));
        options.unshift({
            scope: '',
            label: 'Все скоупы',
            count: items.length,
            selected: selectedScope === '',
        });
        scopeSelect.innerHTML = scopesHbs({ options });
        renderResults();
    };
}
