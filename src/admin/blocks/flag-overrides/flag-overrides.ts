import { ApiError } from '../../../api/api.js';
import { pillTemplate } from '../../../blocks/pill/pill.js';
import { getElement, type TypedForm } from '../../../utils/dom.js';
import { validateEmail } from '../../../validation.js';
import { deleteOverride, getConfig, upsertOverride } from '../../api/admin-api.js';
import type { ConfigDetails, Override, OverrideUpsert } from '../../api/admin-api.types.js';
import resultsHbs from './__results/flag-overrides__results.hbs';

interface OverrideFields {
    user: HTMLInputElement;
    decision: HTMLSelectElement;
}

interface OverrideActions {
    redirectToLogin: (error: unknown) => boolean;
    onBusyChange: (busy: boolean) => void;
    onRefresh: (config: ConfigDetails) => void;
}

const dateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'short', timeStyle: 'short' });
const countFormat = new Intl.NumberFormat('ru');

function overrideRow(rule: Override) {
    return {
        userId: rule.user_id,
        email: rule.email,
        author: rule.created_by.email,
        date: dateFormat.format(new Date(rule.created_at)),
        statusPill: pillTemplate({
            icon: null,
            size: 'xs',
            mix: 'flag-overrides__pill',
            text: rule.enabled ? 'Включён' : 'Исключён',
            color: rule.enabled ? 'mint' : 'pink',
        }),
    };
}

export function initFlagOverrides(
    root: HTMLElement,
    config: ConfigDetails,
    { redirectToLogin, onBusyChange, onRefresh }: OverrideActions,
) {
    const { id } = config;
    const form = getElement<TypedForm<OverrideFields>>(root, '.flag-overrides__form');
    const fieldset = getElement<HTMLFieldSetElement>(form, '.flag-overrides__fields');
    const { user, decision } = form.elements;
    const count = getElement(root, '.flag-overrides__count');
    const notice = getElement(root, '.flag-overrides__notice');
    const error = getElement(root, '.flag-overrides__error');
    const status = getElement(root, '.flag-overrides__status');
    const refreshButton = getElement<HTMLButtonElement>(root, '.flag-overrides__refresh');
    const results = getElement(root, '.flag-overrides__results');
    let rules: Override[] = [];

    function message(element: HTMLElement, text: string): void {
        element.textContent = text;
        element.hidden = !text;
    }

    function renderRules(next: Override[]): void {
        rules = next;
        count.textContent = `${countFormat.format(rules.length)} из 10 000`;
        results.innerHTML = resultsHbs({ rows: rules.map(overrideRow) });
    }

    function setGlobalEnabled(enabled: boolean): void {
        notice.hidden = enabled;
    }

    function setSnapshot(next: ConfigDetails): void {
        setGlobalEnabled(next.value === true);
        renderRules(next.overrides);
        if (!refreshButton.hidden) {
            refreshButton.hidden = true;
            message(error, '');
        }
    }

    async function refresh(success: string, fallbackRules = rules): Promise<void> {
        try {
            const next = await getConfig(id);
            if (!root.isConnected) return;
            setSnapshot(next);
            onRefresh(next);
            message(status, success);
        } catch (failure) {
            if (!root.isConnected || redirectToLogin(failure)) return;
            if (fallbackRules !== rules) renderRules(fallbackRules);
            message(status, success);
            message(error, 'Не удалось обновить список исключений. Попробуйте ещё раз.');
            refreshButton.hidden = false;
        }
    }

    async function run(action: () => Promise<void>, fallback: string): Promise<void> {
        if (fieldset.disabled) return;
        onBusyChange(true);
        message(error, '');
        message(status, '');
        try {
            await action();
        } catch (failure) {
            if (!root.isConnected || redirectToLogin(failure)) return;
            const text =
                failure instanceof ApiError && failure.status < 500
                    ? Object.values(failure.fields ?? {}).join(' ') || failure.message
                    : fallback;
            message(error, text);
        } finally {
            onBusyChange(false);
        }
    }

    form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (fieldset.disabled) return;
        const identifier = user.value.trim();
        const enabled = decision.value === 'include';
        let data: OverrideUpsert;
        if (/^\d+$/.test(identifier)) {
            const userId = Number(identifier);
            if (!Number.isSafeInteger(userId) || userId < 1) {
                message(status, '');
                message(error, 'Введите положительный ID пользователя.');
                user.focus();
                return;
            }
            data = { user_id: userId, enabled };
        } else {
            if (validateEmail(identifier)) {
                message(status, '');
                message(error, 'Введите email или положительный ID пользователя.');
                user.focus();
                return;
            }
            data = { email: identifier, enabled };
        }

        void run(async () => {
            const saved = await upsertOverride(id, data);
            if (!root.isConnected) return;
            form.reset();
            const exists = rules.some((rule) => rule.user_id === saved.user_id);
            const updatedRules = exists
                ? rules.map((rule) => (rule.user_id === saved.user_id ? saved : rule))
                : [...rules, saved];
            await refresh('Исключение сохранено.', updatedRules);
        }, 'Не удалось сохранить исключение. Попробуйте ещё раз.');
    });

    results.addEventListener('click', (event) => {
        if (fieldset.disabled || !(event.target instanceof Element)) return;
        const button = event.target.closest<HTMLButtonElement>('button');
        if (!button) return;

        if (button.dataset.editUser) {
            const rule = rules.find((rule) => String(rule.user_id) === button.dataset.editUser);
            if (!rule) return;
            user.value = String(rule.user_id);
            decision.value = rule.enabled ? 'include' : 'exclude';
            decision.focus();
        }

        if (button.dataset.removeUser) {
            const userId = Number(button.dataset.removeUser);
            void run(async () => {
                await deleteOverride(id, userId);
                if (!root.isConnected) return;
                if (user.value === String(userId)) form.reset();
                await refresh(
                    'Исключение удалено.',
                    rules.filter((rule) => rule.user_id !== userId),
                );
            }, 'Не удалось удалить исключение. Попробуйте ещё раз.');
        }
    });

    refreshButton.addEventListener('click', () => {
        void run(() => refresh('Список исключений обновлён.'), 'Не удалось обновить список.');
    });

    setSnapshot(config);

    return {
        setSnapshot,
        setGlobalEnabled,
        setDisabled(disabled: boolean) {
            fieldset.disabled = disabled;
        },
    };
}
