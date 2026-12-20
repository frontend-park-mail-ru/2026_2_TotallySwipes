import { ApiError } from '../../../api/api.js';
import { getElement, type TypedForm } from '../../../utils/dom.js';
import type {
    Config,
    ConfigCreate,
    ConfigValue,
    Scope,
    ValueType,
} from '../../api/admin-api.types.js';
import { parseConfigValue } from '../config-value/config-value.js';
import configCreateHbs from './config-create.hbs';

interface ConfigCreateFields {
    scope: HTMLSelectElement;
    name: HTMLInputElement;
    kind: HTMLSelectElement;
    value_type: HTMLSelectElement;
    value: HTMLTextAreaElement;
    description: HTMLInputElement;
    client_visible: HTMLInputElement;
}

export function initConfigCreate(
    root: HTMLElement,
    scopes: readonly Scope[],
    onCreate: (draft: ConfigCreate) => Promise<Config>,
    onCreated: (created: Config) => void,
): (scope: string) => void {
    root.innerHTML = configCreateHbs({ scopes });

    const dialog = getElement<HTMLDialogElement>(root, '.config-create');
    const form = getElement<TypedForm<ConfigCreateFields>>(dialog, '.config-create__form');
    const error = getElement(dialog, '.config-create__error');
    const cancel = getElement<HTMLButtonElement>(dialog, '.config-create__cancel');
    const submit = getElement<HTMLButtonElement>(dialog, '.config-create__submit');
    const fields = form.elements;

    function showError(message: string): void {
        error.textContent = message;
        error.hidden = !message;
    }

    function syncKind(): void {
        const isFlag = fields.kind.value === 'flag';
        fields.value_type.disabled = isFlag;
        if (!isFlag) return;
        fields.value_type.value = 'bool';
        if (!fields.value.value.trim()) fields.value.value = 'true';
    }

    fields.kind.addEventListener('change', syncKind);
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', (event) => {
        if (submit.disabled) event.preventDefault();
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (submit.disabled) return;

        const scope = scopes.find((scope) => scope === fields.scope.value);
        if (!scope) {
            showError('Выберите скоуп.');
            fields.scope.focus();
            return;
        }

        const valueType = fields.value_type.value as ValueType;
        let value: ConfigValue;
        try {
            value = parseConfigValue(fields.value.value, valueType);
        } catch {
            showError(`Введите значение типа ${valueType}.`);
            fields.value.focus();
            return;
        }

        const kind = fields.kind.value as ConfigCreate['kind'];
        showError('');
        submit.disabled = true;
        cancel.disabled = true;
        try {
            const created = await onCreate({
                name: fields.name.value,
                scope,
                kind,
                value_type: valueType,
                value,
                rollout_percent: kind === 'flag' ? 0 : null,
                client_visible: fields.client_visible.checked,
                description: fields.description.value.trim(),
            });
            dialog.close();
            onCreated(created);
        } catch (error) {
            if (error instanceof ApiError) {
                showError(Object.values(error.fields ?? {}).join(' ') || error.message);
                if (error.code === 'ALREADY_EXISTS') fields.name.focus();
            } else {
                showError('Не удалось создать настройку. Попробуйте ещё раз.');
            }
        } finally {
            submit.disabled = false;
            cancel.disabled = false;
        }
    });

    return (scope) => {
        form.reset();
        if (scopes.some((availableScope) => availableScope === scope)) fields.scope.value = scope;
        showError('');
        syncKind();
        dialog.showModal();
        fields.name.focus();
    };
}
