import { ApiError } from '../../../api/api.js';
import { showModal } from '../../../blocks/modal/modal.js';
import type { Router } from '../../../router.js';
import { getElement, type TypedForm } from '../../../utils/dom.js';
import { deleteConfig, getConfig, isForbidden, updateConfig } from '../../api/admin-api.js';
import type {
    Config,
    ConfigDetails,
    ConfigValue,
    HistoryEntry,
} from '../../api/admin-api.types.js';
import configHistoryHbs from '../config-history/config-history.hbs';
import { initConfigHistory } from '../config-history/config-history.js';
import flagEvaluationHbs from '../flag-evaluation/flag-evaluation.hbs';
import { initFlagEvaluation } from '../flag-evaluation/flag-evaluation.js';
import { parseConfigValue } from '../config-value/config-value.js';
import flagOverridesHbs from '../flag-overrides/flag-overrides.hbs';
import { initFlagOverrides } from '../flag-overrides/flag-overrides.js';
import flagRolloutHbs from '../flag-rollout/flag-rollout.hbs';
import { initFlagRollout } from '../flag-rollout/flag-rollout.js';
import configDetailsHbs from './config-details.hbs';

interface ConfigDetailsFields {
    value: HTMLInputElement | HTMLTextAreaElement;
    rollout_percent: HTMLInputElement;
    description: HTMLTextAreaElement;
    client_visible: HTMLInputElement;
}

interface Draft {
    value: string | boolean;
    rollout_percent: number | null;
    description: string;
    client_visible: boolean;
}

const dateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'short', timeStyle: 'short' });
const REVERT_VALUE_MAX_LENGTH = 120;

export async function renderConfigDetails(
    container: HTMLElement,
    router: Router,
    routeId: string,
    redirectToLogin: (error: unknown) => boolean,
): Promise<void> {
    const page = document.createElement('div');
    container.replaceChildren(page);
    const id = Number(routeId);
    if (!/^\d+$/.test(routeId) || !Number.isSafeInteger(id) || id < 1) {
        page.innerHTML = configDetailsHbs({ message: 'Настройка не найдена' });
        return;
    }

    async function load(): Promise<void> {
        page.innerHTML = configDetailsHbs({ message: 'Загрузка настройки…' });
        try {
            const config = await getConfig(id);
            if (!page.isConnected) return;
            renderEditor(page, config, router, redirectToLogin);
        } catch (error) {
            if (!page.isConnected || redirectToLogin(error)) return;
            const notFound = error instanceof ApiError && error.status === 404;
            const forbidden = isForbidden(error);
            let message = 'Не удалось загрузить настройку';
            if (notFound) message = 'Настройка не найдена';
            if (forbidden) message = 'Нет доступа';
            page.innerHTML = configDetailsHbs({ message, retry: !notFound && !forbidden });
            if (!notFound && !forbidden) {
                getElement(page, '.config-details__retry').addEventListener('click', load);
            }
        }
    }

    await load();
}

function renderEditor(
    page: HTMLElement,
    initialConfig: ConfigDetails,
    router: Router,
    redirectToLogin: (error: unknown) => boolean,
): void {
    let config: Config = initialConfig;
    const { id, key, kind, value_type: valueType } = config;
    const isFlag = kind === 'flag';
    const isBool = valueType === 'bool';
    const isStructured = valueType === 'array' || valueType === 'json';
    const valueHint =
        key === 'profile.photo_upload_policy'
            ? 'max_file_size_mb — целое от 1 до 10. allowed_mime_types — список форматов из image/jpeg, image/png и image/webp.'
            : '';
    page.innerHTML = configDetailsHbs({
        key,
        typeLabel: isFlag ? 'Флаг' : valueType,
        isFlag,
        isBool,
        isNumber: valueType === 'number',
        isStructured,
        valueHint,
        flagRollout: isFlag ? flagRolloutHbs() : '',
        flagOverrides: isFlag ? flagOverridesHbs() : '',
        flagEvaluation: isFlag ? flagEvaluationHbs() : '',
        configHistory: configHistoryHbs(),
    });

    const form = getElement<TypedForm<ConfigDetailsFields>>(page, '.config-details__form');
    const fields = form.elements;
    const fieldset = getElement<HTMLFieldSetElement>(form, '.config-details__fields');
    const save = getElement<HTMLButtonElement>(form, '.config-details__save');
    const reload = getElement<HTMLButtonElement>(form, '.config-details__reload');
    const restore = getElement<HTMLButtonElement>(form, '.config-details__restore');
    const remove = getElement<HTMLButtonElement>(form, '.config-details__delete');
    const alert = getElement(form, '.config-details__error');
    const status = getElement(form, '.config-details__status');
    const updated = getElement<HTMLTimeElement>(page, '.config-details__updated');
    let busy = false;
    let conflict = false;
    let backup: Partial<Draft> | undefined;
    let savedDraft: Draft;
    const rollout = isFlag ? initFlagRollout(getElement(form, '.flag-rollout')) : null;
    const evaluation = isFlag
        ? initFlagEvaluation(getElement(page, '.flag-evaluation'), {
              configId: id,
              redirectToLogin,
          })
        : null;
    const history = initConfigHistory(getElement(page, '.config-history'), {
        configId: id,
        redirectToLogin,
        onRevert: confirmRevert,
        canRestore: (entry) => restoreChanges(entry).length > 0,
    });
    const overrides = isFlag
        ? initFlagOverrides(getElement(page, '.flag-overrides'), initialConfig, {
              redirectToLogin,
              onBusyChange: setBusy,
              onRefresh(next) {
                  if (next.version !== config.version) showConflict();
                  void history.reload();
                  evaluation?.refresh();
              },
          })
        : null;

    function readDraft(): Draft {
        return {
            value:
                isBool && fields.value instanceof HTMLInputElement
                    ? fields.value.checked
                    : fields.value.value,
            rollout_percent: rollout ? fields.rollout_percent.valueAsNumber : null,
            description: fields.description.value,
            client_visible: fields.client_visible.checked,
        };
    }

    function writeDraft(draft: Draft): void {
        if (isBool && fields.value instanceof HTMLInputElement) {
            fields.value.checked = draft.value === true;
        } else {
            fields.value.value = String(draft.value);
        }
        if (rollout) {
            fields.rollout_percent.value = String(draft.rollout_percent ?? 0);
            rollout.sync();
        }
        fields.description.value = draft.description;
        fields.client_visible.checked = draft.client_visible;
    }

    function applyConfig(next: Config): void {
        config = next;
        let value: Draft['value'] = String(next.value);
        if (isBool) value = next.value === true;
        if (isStructured) value = JSON.stringify(next.value, null, 2);
        writeDraft({
            value,
            rollout_percent: next.rollout_percent,
            description: next.description,
            client_visible: next.client_visible,
        });
        savedDraft = readDraft();
        getElement(page, '.config-details__version').textContent = `Версия ${next.version}`;
        getElement(page, '.config-details__author').textContent = next.updated_by.email;
        updated.dateTime = next.updated_at;
        updated.textContent = dateFormat.format(new Date(next.updated_at));
        if (overrides) overrides.setGlobalEnabled(next.value === true);
        void history.reload();
        evaluation?.refresh();
    }

    function setMessage(element: HTMLElement, message: string): void {
        element.textContent = message;
        element.hidden = !message;
    }

    function syncActions(): void {
        fieldset.disabled = busy;
        save.disabled = busy || conflict;
        remove.disabled = busy || conflict;
        reload.disabled = busy;
        reload.hidden = !conflict;
        restore.disabled = busy || conflict;
        restore.hidden = !backup;
        if (overrides) overrides.setDisabled(busy || conflict);
        history.setDisabled(busy || conflict);
    }

    function setBusy(pending: boolean): void {
        busy = pending;
        syncActions();
    }

    function showConflict(): void {
        conflict = true;
        setMessage(status, '');
        setMessage(
            alert,
            'Настройку уже изменили. Загрузите свежую версию. Черновик можно будет вернуть.',
        );
    }

    async function run(action: () => Promise<void>, fallback: string): Promise<void> {
        setBusy(true);
        setMessage(alert, '');
        setMessage(status, '');
        try {
            await action();
        } catch (error) {
            if (!page.isConnected || redirectToLogin(error)) return;
            let message = fallback;
            if (error instanceof ApiError && error.status < 500) {
                message = Object.values(error.fields ?? {}).join(' ') || error.message;
                if (error.code === 'VERSION_CONFLICT') {
                    showConflict();
                    return;
                }
            }
            setMessage(alert, message);
        } finally {
            setBusy(false);
        }
    }

    form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (busy || conflict) return;
        const draft = readDraft();
        let value: ConfigValue = config.value;
        try {
            if (draft.value !== savedDraft.value) {
                value =
                    typeof draft.value === 'boolean'
                        ? draft.value
                        : parseConfigValue(draft.value, valueType);
            }
        } catch {
            setMessage(status, '');
            setMessage(alert, `Введите корректное значение типа ${valueType}.`);
            fields.value.focus();
            return;
        }

        void run(async () => {
            const next = await updateConfig(id, {
                value,
                ...(isFlag ? { rollout_percent: draft.rollout_percent } : {}),
                client_visible: draft.client_visible,
                description:
                    draft.description === savedDraft.description
                        ? config.description
                        : draft.description,
                version: config.version,
            });
            if (!page.isConnected) return;
            backup = undefined;
            applyConfig(next);
            setMessage(
                status,
                next.client_visible
                    ? 'Настройка сохранена. Открытый продукт получит её при обновлении настроек.'
                    : 'Настройка сохранена. Видимость на продуктовом фронте выключена.',
            );
        }, 'Не удалось сохранить настройку. Попробуйте ещё раз.');
    });

    reload.addEventListener('click', () => {
        if (busy) return;
        const draft = readDraft();
        void run(async () => {
            const next = await getConfig(id);
            if (!page.isConnected) return;
            const changes = { ...backup };
            if (draft.value !== savedDraft.value) changes.value = draft.value;
            if (draft.rollout_percent !== savedDraft.rollout_percent) {
                changes.rollout_percent = draft.rollout_percent;
            }
            if (draft.description !== savedDraft.description)
                changes.description = draft.description;
            if (draft.client_visible !== savedDraft.client_visible) {
                changes.client_visible = draft.client_visible;
            }
            backup = Object.keys(changes).length ? changes : undefined;
            applyConfig(next);
            if (overrides) overrides.setSnapshot(next);
            conflict = false;
            setMessage(status, `Загружена версия ${next.version}.`);
        }, 'Не удалось загрузить свежую версию. Попробуйте ещё раз.');
    });

    restore.addEventListener('click', () => {
        if (!backup || busy || conflict) return;
        const firstField = Object.keys(backup)[0] as keyof Draft;
        writeDraft({ ...readDraft(), ...backup });
        backup = undefined;
        syncActions();
        setMessage(status, 'Черновик восстановлен. Проверьте поля перед сохранением.');
        fields[firstField].focus();
    });

    const formatValue = (value: unknown) => {
        const text = JSON.stringify(value) ?? String(value);
        return text.length > REVERT_VALUE_MAX_LENGTH
            ? `${text.slice(0, REVERT_VALUE_MAX_LENGTH)}…`
            : text;
    };

    /**
     * Поля настройки из after записи, которые отличаются от текущих. Только их и вернёт кнопка.
     *
     * @param {HistoryEntry} entry
     * @returns {Array} Пары [поле, значение после правки].
     */
    function restoreChanges(entry: HistoryEntry): [keyof Config, unknown][] {
        const restorable: (keyof Config)[] = [
            'value',
            'rollout_percent',
            'constraints',
            'client_visible',
            'description',
        ];

        return restorable
            .filter((field) => entry.after !== null && field in entry.after)
            .map((field): [keyof Config, unknown] => [field, entry.after?.[field]])
            .filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(config[field]));
    }

    // «Вернуть это значение» -- обычное сохранение (PUT) значений после выбранной правки:
    // те же проверки, занятость и конфликт версий, что у кнопки «Сохранить».
    function confirmRevert(entry: HistoryEntry): void {
        if (busy || conflict) return;
        const changes = restoreChanges(entry);
        if (changes.length === 0) return;

        const text = changes
            .map(
                ([field, value]) =>
                    `${field} станет ${formatValue(value)} (сейчас ${formatValue(config[field])})`,
            )
            .join('; ');

        showModal({
            title: 'Вернуть это значение?',
            text: `${text}. Это новая правка, история сохранится.`,
            buttonText: 'Вернуть',
            cancelText: 'Оставить как есть',
            onClose: (decision) => {
                if (decision !== 'confirm' || !page.isConnected || busy || conflict) return;
                const restored = { ...config, ...Object.fromEntries(changes) } as Config;
                void run(async () => {
                    const next = await updateConfig(id, {
                        value: restored.value,
                        ...(isFlag ? { rollout_percent: restored.rollout_percent } : {}),
                        ...(valueType === 'number' ? { constraints: restored.constraints } : {}),
                        client_visible: restored.client_visible,
                        description: restored.description,
                        version: config.version,
                    });
                    if (!page.isConnected) return;
                    backup = undefined;
                    applyConfig(next);
                    setMessage(status, `Значение из записи #${entry.id} возвращено.`);
                }, 'Не удалось вернуть значение. Попробуйте ещё раз.');
            },
        });
    }

    remove.addEventListener('click', () => {
        if (busy || conflict) return;
        showModal({
            title: 'Удалить настройку?',
            text: `Настройка ${key} исчезнет из списка и продуктового конфига.`,
            buttonText: 'Удалить',
            cancelText: 'Отмена',
            onClose: (decision) => {
                if (decision !== 'confirm' || !page.isConnected || busy || conflict) return;
                void run(async () => {
                    await deleteConfig(id, config.version);
                    if (page.isConnected) router.go('/admin/configs', { replace: true });
                }, 'Не удалось удалить настройку. Попробуйте ещё раз.');
            },
        });
    });

    applyConfig(config);
    if (document.activeElement === document.body)
        getElement(page, '.config-details__title').focus();
}
