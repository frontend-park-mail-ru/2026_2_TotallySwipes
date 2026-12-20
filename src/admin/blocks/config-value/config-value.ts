import type { ConfigValue, ValueType } from '../../api/admin-api.types.js';

export function parseConfigValue(raw: string, type: ValueType): ConfigValue {
    if (type === 'string') return raw;

    const value: unknown = JSON.parse(raw);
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
            if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
                return value as Record<string, unknown>;
            }
            break;
    }
    throw new Error('Значение не соответствует типу');
}
