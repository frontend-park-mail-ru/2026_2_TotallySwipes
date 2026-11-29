import { ApiError, getProfileById } from '../../../api/api.js';
import { showToast } from '../../../blocks/toast/toast.js';
import { isNetworkError } from '../../../network.js';
import { getElement } from '../../../utils/dom.js';
import { listReports, reviewReport } from '../../api/admin-api.js';
import type { AdminReport, AdminReportsPage } from '../../api/admin-api.types.js';
import rowsHbs from './__rows/admin-reports__rows.hbs';
import reportsHbs from './admin-reports.hbs';

const dateFormat = new Intl.DateTimeFormat('ru', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
});

const reasonLabels = new Map([
    ['spam', 'Спам и реклама'],
    ['fake_profile', 'Поддельный профиль'],
    ['fraud', 'Мошенничество'],
    ['harassment', 'Оскорбления или угрозы'],
    ['inappropriate_content', 'Неприемлемые фото или текст'],
    ['other', 'Другая причина'],
]);

export function renderAdminReports(
    container: HTMLElement,
    redirectToLogin: (error: unknown) => boolean,
): void {
    container.innerHTML = reportsHbs();

    const page = getElement(container, '.admin-reports');
    const heading = getElement(page, '.admin-reports__title');
    const panel = getElement(page, '.admin-reports__panel');
    const rows = getElement(page, '.admin-reports__rows');
    const status = getElement(page, '.admin-reports__status');
    const more = getElement<HTMLButtonElement>(page, '.admin-reports__more');
    const moreText = getElement(more, '.button__text');
    const dialog = getElement<HTMLDialogElement>(page, '.admin-reports__dialog');
    const form = getElement(dialog, '.admin-reports__form');
    const title = getElement(dialog, '.admin-reports__title');
    const text = getElement(dialog, '.admin-reports__dialog-text');
    const errorMessage = getElement(dialog, '.admin-reports__error');
    const cancel = getElement<HTMLButtonElement>(dialog, '.admin-reports__cancel');
    const confirm = getElement<HTMLButtonElement>(dialog, '.admin-reports__confirm');
    const confirmText = getElement(confirm, '.button__text');

    const profileNames = new Map<number, Promise<string>>();
    let cursor: AdminReportsPage['next_cursor'] = null;
    let selection: { row: Element; id: number; block: boolean; actionText: string } | null = null;

    function addRows(items: AdminReport[]): void {
        const start = rows.children.length;
        rows.insertAdjacentHTML(
            'beforeend',
            rowsHbs({
                items: items.map((report) => ({
                    ...report,
                    reasonLabel: reasonLabels.get(report.reason) ?? report.reason,
                    date: dateFormat.format(new Date(report.created_at)),
                })),
            }),
        );

        items.forEach(({ reported_user_id }, index) => {
            const link = getElement(rows.children[start + index], '.admin-reports__profile');
            let name = profileNames.get(reported_user_id);
            if (!name) {
                name = getProfileById(reported_user_id)
                    .then((profile) => `${profile.name}, ${profile.age}`)
                    .catch(() => '');
                profileNames.set(reported_user_id, name);
            }
            void name.then((label) => {
                if (label && link.isConnected) link.textContent = label;
            });
        });
    }

    function showQueue(): void {
        panel.hidden = rows.children.length === 0;
        const emptyText = cursor ? 'Загрузите следующую страницу.' : 'Нет жалоб на рассмотрении.';
        status.textContent = panel.hidden ? emptyText : '';
    }

    async function load(): Promise<void> {
        if (more.disabled) return;
        more.disabled = true;
        status.textContent = 'Загрузка жалоб...';

        try {
            const data = await listReports({ cursor });
            if (!page.isConnected) return;

            addRows(data.items);
            cursor = data.next_cursor;
            more.hidden = !cursor;
            moreText.textContent = 'Загрузить ещё';
            showQueue();
        } catch (error) {
            if (!page.isConnected || redirectToLogin(error)) return;

            const forbidden = error instanceof ApiError && error.status === 403;
            status.textContent = forbidden
                ? 'Нет доступа к очереди жалоб.'
                : 'Не удалось загрузить жалобы.';
            more.hidden = forbidden;
            moreText.textContent = 'Повторить';
        } finally {
            more.disabled = false;
        }
    }

    function finishReview(row: Element, message: string): void {
        dialog.close();
        row.remove();
        if (!more.disabled) showQueue();
        (panel.hidden ? heading : panel).focus();
        showToast(message);
    }

    rows.addEventListener('click', (event) => {
        if (!(event.target instanceof Element) || dialog.open) return;
        const button = event.target.closest<HTMLButtonElement>('[data-action]');
        if (!button) return;
        const row = button.closest<HTMLElement>('.admin-reports__row');
        if (!row) return;

        const block = button.dataset.action === 'block';
        const profile = getElement(row, '.admin-reports__profile').textContent;
        const actionText = block ? 'Заблокировать' : 'Отклонить';
        selection = { row, id: Number(row.dataset.reportId), block, actionText };

        title.textContent = block ? 'Заблокировать профиль?' : 'Отклонить жалобу?';
        text.textContent = block
            ? `Профиль "${profile}" будет заблокирован.`
            : `Профиль "${profile}" останется активным.`;
        errorMessage.textContent = '';
        confirm.classList.toggle('admin-reports__button_danger', block);
        confirmText.textContent = actionText;
        dialog.showModal();
    });

    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', (event) => {
        if (confirm.disabled) event.preventDefault();
    });

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (!selection || confirm.disabled) return;

        const { row, id, block, actionText } = selection;
        errorMessage.textContent = '';
        confirm.disabled = true;
        cancel.disabled = true;
        confirmText.textContent = 'Сохраняем...';

        try {
            await reviewReport(id, {
                status: block ? 'resolved' : 'rejected',
                block_user: block,
            });
            if (page.isConnected) {
                finishReview(row, block ? 'Профиль заблокирован' : 'Жалоба отклонена');
            }
        } catch (error) {
            if (!page.isConnected || redirectToLogin(error)) return;

            if (error instanceof ApiError && [404, 409].includes(error.status)) {
                finishReview(
                    row,
                    error.status === 409 ? 'Жалоба уже рассмотрена' : 'Жалоба больше недоступна',
                );
            } else {
                errorMessage.textContent = reviewErrorMessage(error);
            }
        } finally {
            confirm.disabled = false;
            cancel.disabled = false;
            confirmText.textContent = actionText;
            if (dialog.open && page.isConnected) confirm.focus();
        }
    });

    more.addEventListener('click', load);
    void load();
}

function reviewErrorMessage(error: unknown): string {
    if (isNetworkError(error)) return 'Нет соединения с интернетом. Проверьте подключение.';
    if (error instanceof ApiError) {
        if (error.status === 403) return 'Недостаточно прав для рассмотрения жалоб.';
        if (error.status === 503) return 'Сервис блокировки недоступен. Попробуйте позже.';
    }
    return 'Не удалось сохранить решение. Попробуйте ещё раз.';
}
