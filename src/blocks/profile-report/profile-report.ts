import { ApiError, sendReport } from '../../api/api.js';
import type { FeedItem } from '../../api/api.types.js';
import { isNetworkError } from '../../network.js';
import { isReportReason, REPORT_REASON_LABELS } from '../../report-reasons.js';
import { getElement, type TypedForm } from '../../utils/dom.js';
import { showToast } from '../toast/toast.js';
import profileReportHbs from './profile-report.hbs';

interface ReportFields {
    reason: HTMLSelectElement;
    description: HTMLTextAreaElement;
}

export function openProfileReport(
    container: HTMLElement,
    { user_id, name, age }: Pick<FeedItem, 'user_id' | 'name' | 'age'>,
    trigger: HTMLButtonElement,
): void {
    if (container.querySelector('.profile-report')) return;

    container.insertAdjacentHTML(
        'beforeend',
        profileReportHbs({ name, age, reasons: REPORT_REASON_LABELS }),
    );
    const dialog = getElement<HTMLDialogElement>(container, '.profile-report');
    const form = getElement<TypedForm<ReportFields>>(dialog, '.profile-report__form');
    const { reason, description } = form.elements;
    const counter = getElement(dialog, '.profile-report__counter');
    const error = getElement(dialog, '.profile-report__error');
    const close = getElement<HTMLButtonElement>(dialog, '.profile-report__close');
    const cancel = getElement<HTMLButtonElement>(dialog, '.profile-report__cancel');
    const submit = getElement<HTMLButtonElement>(dialog, '.profile-report__submit');
    const submitText = getElement(submit, '.button__text');

    function setSubmitting(sending: boolean): void {
        reason.disabled = sending;
        description.disabled = sending;
        close.disabled = sending;
        cancel.disabled = sending;
        submit.disabled = sending || !reason.value;
        submitText.textContent = sending ? 'Отправляем...' : 'Отправить жалобу';
    }

    reason.addEventListener('change', () => {
        submit.disabled = !reason.value;
    });
    description.addEventListener('input', () => {
        counter.textContent = `${description.value.length} / ${description.maxLength}`;
    });
    close.addEventListener('click', () => dialog.close());
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', (event) => {
        if (cancel.disabled) event.preventDefault();
    });
    dialog.addEventListener('close', () => {
        dialog.remove();
        if (trigger.isConnected) trigger.focus();
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const selectedReason = reason.value;
        if (
            submit.disabled ||
            !isReportReason(selectedReason) ||
            description.value.length > description.maxLength
        )
            return;

        error.textContent = '';
        setSubmitting(true);

        try {
            await sendReport({
                reason: selectedReason,
                target_user_id: user_id,
                text: description.value.trim() || REPORT_REASON_LABELS[selectedReason],
            });
        } catch (requestError) {
            if (!dialog.isConnected) return;

            error.textContent = reportErrorMessage(requestError);
            setSubmitting(false);
            submit.focus();
            return;
        }

        if (!dialog.isConnected) return;

        dialog.close();
        showToast('Жалоба отправлена');
    });

    dialog.showModal();
}

function reportErrorMessage(error: unknown): string {
    if (isNetworkError(error)) return 'Нет соединения с интернетом. Проверьте подключение.';
    if (error instanceof ApiError) {
        if (error.status === 404) return 'Пользователь недоступен.';
        if (error.status === 400) return 'Проверьте причину и описание жалобы.';
    }
    return 'Не удалось отправить жалобу. Попробуйте ещё раз.';
}
