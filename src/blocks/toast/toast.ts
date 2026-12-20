import toastHbs from './toast.hbs';
import { getElement } from '../../utils/dom.js';

const DEFAULT_DURATION_MS = 5000;

let container: HTMLElement | null = null;

/**
 * @returns Контейнер тостов, создаётся при первом вызове.
 */
function getContainer(): HTMLElement {
    if (!container?.isConnected) {
        container = document.createElement('div');
        container.className = 'toasts';
        document.body.append(container);
    }

    return container;
}

/**
 * @param message - Текст уведомления.
 * @returns Такой тост уже на экране и ещё не скрывается.
 */
function isShown(message: string): boolean {
    return [...getContainer().children].some(
        (toast) =>
            !toast.classList.contains('toast_hiding') &&
            toast.querySelector('.toast__text')?.textContent === message,
    );
}

/**
 * Показывает уведомление, которое само скрывается. Такой же тост, который уже
 * на экране, второй раз не показывается.
 *
 * @param message - Текст уведомления.
 * @param duration - Время показа в мс.
 * @param mix - Дополнительный класс тоста.
 */
export function showToast(message: string, duration = DEFAULT_DURATION_MS, mix = ''): void {
    if (isShown(message)) return;

    const template = document.createElement('template');
    template.innerHTML = toastHbs({ message, mix }).trim();

    const toast = template.content.firstElementChild;
    if (!(toast instanceof HTMLElement)) return;

    toast.style.setProperty('--toast-duration', `${duration}ms`);

    const hide = () => {
        clearTimeout(timerId);
        toast.classList.add('toast_hiding');
    };
    const timerId = setTimeout(hide, duration);

    getElement(toast, '.toast__close').addEventListener('click', hide);
    toast.addEventListener('animationend', (event) => {
        if (event.animationName === 'toast-out') {
            toast.remove();
        }
    });

    getContainer().append(toast);
}

/**
 * Показывает уведомление об ошибке: с розовой рамкой.
 *
 * @param message - Текст уведомления.
 */
export function showErrorToast(message: string): void {
    showToast(message, DEFAULT_DURATION_MS, 'toast_view_error');
}

/**
 * Показывает уведомление о том, что действие ещё выполняется: с оранжевой рамкой.
 *
 * @param message - Текст уведомления.
 */
export function showPendingToast(message: string): void {
    showToast(message, DEFAULT_DURATION_MS, 'toast_view_pending');
}

/**
 * Показывает уведомление об успехе: с зелёной рамкой.
 *
 * @param message - Текст уведомления.
 */
export function showSuccessToast(message: string): void {
    showToast(message, DEFAULT_DURATION_MS, 'toast_view_success');
}
