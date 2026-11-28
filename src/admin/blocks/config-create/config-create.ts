import { getElement, type TypedForm } from '../../../utils/dom.js';
import type { ConfigDraft, ConfigValue, ConfigValueType } from '../../api/admin-api.types.js';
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

function parseValue(raw: string, type: ConfigValueType): ConfigValue {
    if (type === 'string') return raw;

    const value: ConfigValue = JSON.parse(raw);
    switch (type) {
        case 'bool':
            if (typeof value === 'boolean') return value;
            break;
        case 'number':
            if (typeof value === 'number' && Number.isFinite(value)) return value;
            break;
        case 'array':
            if (Array.isArray(value)) return value;
            break;
        case 'json':
            if (value !== null && typeof value === 'object' && !Array.isArray(value)) return value;
            break;
    }
    throw new Error('Значение не соответствует типу');
}

export function initConfigCreate(
    root: HTMLElement,
    scopes: readonly string[],
    onCreate: (draft: ConfigDraft) => string | null,
): (scope: string) => void {
    root.innerHTML = configCreateHbs({ scopes });

    const dialog = getElement<HTMLDialogElement>(root, '.config-create');
    const form = getElement<TypedForm<ConfigCreateFields>>(dialog, '.config-create__form');
    const error = getElement(dialog, '.config-create__error');
    const cancel = getElement(dialog, '.config-create__cancel');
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
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        const valueType = fields.value_type.value as ConfigValueType;
        let value: ConfigValue;
        try {
            value = parseValue(fields.value.value, valueType);
        } catch {
            showError(`Введите значение типа ${valueType}.`);
            fields.value.focus();
            return;
        }

        const kind = fields.kind.value as ConfigDraft['kind'];
        const message = onCreate({
            name: fields.name.value,
            scope: fields.scope.value,
            kind,
            value_type: valueType,
            value,
            rollout_percent: kind === 'flag' ? 0 : null,
            client_visible: fields.client_visible.checked,
            description: fields.description.value.trim(),
        });
        if (message) {
            showError(message);
            fields.name.focus();
            return;
        }
        dialog.close();
    });

    return (scope) => {
        form.reset();
        if (scopes.includes(scope)) fields.scope.value = scope;
        showError('');
        syncKind();
        dialog.showModal();
        fields.name.focus();
    };
}
