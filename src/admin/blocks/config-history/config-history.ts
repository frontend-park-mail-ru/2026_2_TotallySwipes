import { getElement } from '../../../utils/dom.js';
import { listHistory } from '../../api/admin-api.js';
import type { HistoryAction, HistoryEntry } from '../../api/admin-api.types.js';
import itemsHbs from './__items/config-history__items.hbs';

const PAGE_SIZE = 6;

const ACTION_LABELS: Record<HistoryAction, string> = {
    create: 'создал',
    update: 'изменил',
    delete: 'удалил',
    revert: 'вернул прежнее значение',
    override_set: 'задал исключение',
    override_delete: 'удалил исключение',
    admin_add: 'выдал доступ к админке',
    admin_remove: 'отозвал доступ к админке',
};

const timeFormat = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'short' });

/** Параметры блока «История». */
export interface ConfigHistoryOptions {
    /** Только записи этой настройки. Без него -- общая лента всех изменений. */
    configId?: number;
    /** Вызывается по кнопке «Вернуть это значение». Сохранение и его ошибки обрабатывает вызывающий код. */
    onRevert?: (entry: HistoryEntry) => void;
    /** Изменит ли что-то возврат значения из записи. Если нет, кнопку не показываем. */
    canRestore?: (entry: HistoryEntry) => boolean;
    /** Уводит на вход при 401. Возвращает true, если увёл. */
    redirectToLogin: (error: unknown) => boolean;
}

/** Строка diff: что было или что стало. */
interface DiffLine {
    /** removed -- значение до правки, added -- после. */
    kind: 'removed' | 'added';
    /** Текст строки, например «− rollout_percent: 10». */
    text: string;
}

/**
 * @param {string} iso
 * @returns {string} «только что», «5 мин назад», «3 ч назад» или дата, если прошло больше суток.
 */
function timeAgo(iso: string): string {
    const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
    if (minutes < 1) return 'только что';
    if (minutes < 60) return `${minutes} мин назад`;

    const hours = Math.round(minutes / 60);
    return hours < 24 ? `${hours} ч назад` : dateFormat.format(new Date(iso));
}

/**
 * Строки diff для записи. Если есть и before, и after, показывает каждое изменённое поле
 * парой «было / стало». Иначе -- то, что появилось или пропало, целиком.
 *
 * @param {HistoryEntry} entry
 * @returns {DiffLine[]}
 */
function diffLines({ before, after }: HistoryEntry): DiffLine[] {
    const format = (value: unknown) => JSON.stringify(value);

    if (before && after) {
        const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])];
        return fields.flatMap((field): DiffLine[] => [
            { kind: 'removed', text: `− ${field}: ${format(before[field])}` },
            { kind: 'added', text: `+ ${field}: ${format(after[field])}` },
        ]);
    }
    if (after) {
        return [{ kind: 'added', text: `+ ${format(after)}` }];
    }
    if (before) {
        return [{ kind: 'removed', text: `− ${format(before)}` }];
    }

    return [];
}

/**
 * Блок «История»: последние изменения настройки или всех настроек, подгрузка страниц
 * и кнопка «Отменить это изменение» у записей, которые можно отменить. Загружает записи
 * при вызове reload.
 *
 * @param {HTMLElement} root - Блок из config-history.hbs.
 * @param {ConfigHistoryOptions} options
 * @returns {{reload: Function, setDisabled: Function}}
 */
export function initConfigHistory(
    root: HTMLElement,
    { configId, onRevert, canRestore, redirectToLogin }: ConfigHistoryOptions,
) {
    const items = getElement(root, '.config-history__items');
    const error = getElement(root, '.config-history__error');
    const more = getElement<HTMLButtonElement>(root, '.config-history__more');
    const retry = getElement<HTMLButtonElement>(root, '.config-history__retry');

    let entries: HistoryEntry[] = [];
    let nextBeforeId: number | null = null;
    let disabled = false;
    // Растёт при каждом запросе: ответ на устаревший запрос не применяется.
    let request = 0;
    let retryAppend = false;

    // Вернуть можно значение после правки, отката или создания настройки, если оно отличается от текущего.
    const isRevertible = (entry: HistoryEntry) =>
        Boolean(onRevert) &&
        ['update', 'revert', 'create'].includes(entry.action) &&
        entry.after !== null &&
        (canRestore?.(entry) ?? true);

    function syncDisabled(): void {
        more.disabled = disabled;
        root.querySelectorAll<HTMLButtonElement>('.config-history__revert').forEach((button) => {
            button.disabled = disabled;
        });
    }

    function render(): void {
        if (entries.length === 0) {
            items.innerHTML = '<p class="config-history__empty">Изменений пока нет</p>';
        } else {
            const views = entries.map((entry) => ({
                id: entry.id,
                createdAt: entry.created_at,
                time: timeFormat.format(new Date(entry.created_at)),
                ago: timeAgo(entry.created_at),
                actor: entry.actor.email,
                action: ACTION_LABELS[entry.action] ?? entry.action,
                withKey: configId === undefined && entry.key !== null,
                key: entry.key,
                configId: entry.config_id,
                revertedFrom: entry.reverted_from,
                lines: diffLines(entry),
                revertible: isRevertible(entry),
            }));
            items.innerHTML = `<ul class="config-history__list">${itemsHbs({ items: views })}</ul>`;
        }

        more.hidden = nextBeforeId === null;
        syncDisabled();
    }

    async function load(append: boolean): Promise<void> {
        const current = ++request;
        error.hidden = true;
        retry.hidden = true;
        if (!append) {
            more.hidden = true;
        }

        try {
            const page = await listHistory({
                configId,
                beforeId: append ? (nextBeforeId ?? undefined) : undefined,
                limit: PAGE_SIZE,
            });
            if (current !== request || !root.isConnected) return;

            entries = append ? [...entries, ...page.items] : page.items;
            nextBeforeId = page.next_before_id;
            render();
        } catch (failure) {
            if (current !== request || !root.isConnected || redirectToLogin(failure)) return;

            error.textContent = 'Не удалось загрузить историю.';
            error.hidden = false;
            retryAppend = append;
            retry.hidden = false;
        }
    }

    items.addEventListener('click', (event) => {
        if (disabled || !(event.target instanceof Element)) return;

        const button = event.target.closest<HTMLButtonElement>('[data-revert]');
        const entry = entries.find((item) => String(item.id) === button?.dataset.revert);
        if (entry && onRevert) {
            onRevert(entry);
        }
    });

    more.addEventListener('click', () => {
        if (!disabled && nextBeforeId !== null) {
            void load(true);
        }
    });

    retry.addEventListener('click', () => {
        void load(retryAppend);
    });

    items.innerHTML = '<p class="config-history__empty">Загрузка истории…</p>';

    return {
        /** Загружает первую страницу заново, например после сохранения. */
        reload: () => load(false),
        /** Блокирует подгрузку и откат, пока карточка занята. */
        setDisabled(value: boolean) {
            disabled = value;
            syncDisabled();
        },
    };
}
