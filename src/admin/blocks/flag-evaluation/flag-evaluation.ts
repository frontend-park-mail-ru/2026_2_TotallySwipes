import { ApiError } from '../../../api/api.js';
import { pillTemplate } from '../../../blocks/pill/pill.js';
import type { AccentColor } from '../../../colors.js';
import { getElement, type TypedForm } from '../../../utils/dom.js';
import { evaluateFlag } from '../../api/admin-api.js';
import type { EvaluateReason, EvaluateResult } from '../../api/admin-api.types.js';
import resultHbs from './__result/flag-evaluation__result.hbs';

// Тот же шаблон, что у сервера: десятичное число без ведущих нулей.
const USER_ID_PATTERN = /^[1-9][0-9]{0,18}$/;

/** Как показать причину решения. */
interface ReasonView {
    /** Пояснение под решением. */
    text: string;
    /** Цвет плашки с кодом причины. */
    color: AccentColor;
}

const REASONS: Record<EvaluateReason, ReasonView> = {
    globally_disabled: {
        text: 'Флаг выключен для всех. Это сильнее даже персонального включения.',
        color: 'sun',
    },
    excluded: { text: 'Пользователь принудительно исключён.', color: 'pink' },
    included: { text: 'Пользователь принудительно включён.', color: 'lilac' },
    rollout: { text: 'Попал в процент раскатки.', color: 'mint' },
    outside_rollout: { text: 'Не попал в процент раскатки.', color: 'pink' },
};

const timeFormat = new Intl.DateTimeFormat('ru', { timeStyle: 'medium' });

/** Поля формы проверки. */
interface EvaluationFields {
    /** ID пользователя, которого проверяем. */
    user_id: HTMLInputElement;
}

/** Параметры блока «Проверить для пользователя». */
export interface FlagEvaluationOptions {
    /** ID флага. */
    configId: number;
    /** Уводит на вход при 401. Возвращает true, если увёл. */
    redirectToLogin: (error: unknown) => boolean;
}

/**
 * Данные для шаблона результата.
 *
 * @param {EvaluateResult} result
 * @returns {Object}
 */
function resultView(result: EvaluateResult) {
    const reason = REASONS[result.reason] ?? { text: result.reason, color: 'sky' };
    const { bucket, threshold } = result;
    const hasBucket = bucket !== null && threshold !== null;

    return {
        userId: result.user_id,
        reasonPill: pillTemplate({
            text: result.reason,
            icon: null,
            size: 'xs',
            color: reason.color,
        }),
        decision: result.enabled ? 'Включён' : 'Выключен',
        reason: reason.text,
        hasBucket,
        bucket,
        threshold,
        // bucket 0--9999 и threshold 0--10000 переводим в проценты ширины полосы.
        bucketPercent: (bucket ?? 0) / 100,
        thresholdPercent: (threshold ?? 0) / 100,
        comparison: bucket !== null && threshold !== null && bucket < threshold ? '<' : '≥',
        flagVersion: result.flag_version,
        revision: result.config_revision,
        time: timeFormat.format(new Date(result.evaluated_at)),
    };
}

/**
 * Блок «Проверить для пользователя»: итог флага для одного пользователя с причиной.
 * Ничего не меняет на сервере.
 *
 * @param {HTMLElement} root - Блок из flag-evaluation.hbs.
 * @param {FlagEvaluationOptions} options
 * @returns {{refresh: Function}}
 */
export function initFlagEvaluation(
    root: HTMLElement,
    { configId, redirectToLogin }: FlagEvaluationOptions,
) {
    const form = getElement<TypedForm<EvaluationFields>>(root, '.flag-evaluation__form');
    const input = form.elements.user_id;
    const submit = getElement<HTMLButtonElement>(form, '.flag-evaluation__submit');
    const error = getElement(root, '.flag-evaluation__error');
    const result = getElement(root, '.flag-evaluation__result');

    // ID последней успешной проверки: по нему результат обновляется после правок флага.
    let checkedUserId: string | null = null;
    // Растёт при каждом запросе: ответ на устаревший запрос не применяется.
    let request = 0;

    function showError(text: string): void {
        error.textContent = text;
        error.hidden = !text;
    }

    async function check(userId: string): Promise<void> {
        const current = ++request;
        submit.disabled = true;
        showError('');
        result.textContent = '';

        try {
            const next = await evaluateFlag(configId, userId);
            if (current !== request || !root.isConnected) return;

            checkedUserId = userId;
            result.innerHTML = resultHbs(resultView(next));
        } catch (failure) {
            if (current !== request || !root.isConnected || redirectToLogin(failure)) return;

            const text =
                failure instanceof ApiError && failure.status < 500
                    ? Object.values(failure.fields ?? {}).join(' ') || failure.message
                    : 'Не удалось проверить флаг. Попробуйте ещё раз.';
            showError(text);
        } finally {
            if (current === request) {
                submit.disabled = false;
            }
        }
    }

    form.addEventListener('submit', (event) => {
        event.preventDefault();
        const userId = input.value.trim();

        if (!USER_ID_PATTERN.test(userId)) {
            showError('ID — положительное целое число без ведущих нулей.');
            input.focus();
            return;
        }

        void check(userId);
    });

    return {
        /** Проверяет того же пользователя заново, например после сохранения флага. */
        refresh(): void {
            if (checkedUserId !== null) {
                void check(checkedUserId);
            }
        },
    };
}
