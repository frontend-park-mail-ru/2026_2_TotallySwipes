import { logout } from '../../api/api.js';
import { getElement } from '../../utils/dom.js';
import modalHbs from './modal.hbs';

export interface ModalData {
    image?: string;
    title: string;
    text: string;
    buttonText?: string;
    cancelText?: string;
    locked?: boolean;
    onClose?: (returnValue: string) => void;
}

let isLocked = false;

export function showAccountBlockedModal(root: HTMLElement): void {
    root.inert = true;
    root.replaceChildren();
    showModal({
        title: 'Аккаунт заблокирован',
        text: 'Ваш аккаунт заблокирован в связи с жалобами на ваш профиль.',
        image: '/icons/mascot-error.svg',
        locked: true,
    });
}

function initBlockedLogout(modal: HTMLDialogElement): void {
    const button = getElement<HTMLButtonElement>(modal, '.modal__logout');
    const error = getElement(modal, '.modal__error');

    button.addEventListener('click', async () => {
        if (button.disabled) return;
        button.disabled = true;
        error.textContent = '';

        try {
            await logout();
        } catch {
            error.textContent = 'Не удалось выйти из аккаунта. Попробуйте ещё раз.';
            button.disabled = false;
            button.focus();
            return;
        }

        location.replace('/login');
    });
}

/**
 * Показывает модальное окно и удаляет его после закрытия.
 *
 * @param {Object} params
 * @param {string} [params.image] - Путь к картинке.
 * @param {string} params.title
 * @param {string} params.text
 * @param {string} [params.buttonText='Ок']
 * @param {string} [params.cancelText] - Текст второй кнопки. Без него кнопка одна.
 * @param {boolean} [params.locked=false] - Блокирующее окно с выходом из аккаунта.
 * @param {function(string): void} [params.onClose] - Получает returnValue диалога:
 *     'confirm' или 'cancel'; при закрытии по Esc - пустая строка.
 */
export function showModal({
    image,
    title,
    text,
    buttonText = 'Ок',
    cancelText,
    locked = false,
    onClose,
}: ModalData): void {
    if (isLocked) return;
    if (locked) {
        isLocked = true;
        document.querySelectorAll('.modal[open]').forEach((modal) => modal.remove());
    }

    document.body.insertAdjacentHTML(
        'beforeend',
        modalHbs({ image, title, text, buttonText, cancelText, locked }),
    );

    const modal = document.body.lastElementChild;
    if (!(modal instanceof HTMLDialogElement)) return;

    if (locked) {
        modal.addEventListener('cancel', (event) => event.preventDefault());
        initBlockedLogout(modal);
    }
    modal.addEventListener('close', () => {
        modal.remove();
        onClose?.(modal.returnValue);
    });
    modal.showModal();
}
