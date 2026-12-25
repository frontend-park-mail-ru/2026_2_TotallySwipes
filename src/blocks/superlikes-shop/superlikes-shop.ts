import {
    ApiError,
    createSuperlikesPayment,
    getSuperlikesPayment,
    getSuperlikesPrice,
} from '../../api/api.js';
import type { SuperlikesPayment, SuperlikesPrice } from '../../api/api.types.js';
import { isNetworkError, showOfflineToast } from '../../network.js';
import type { SuperlikesBalanceStore } from '../../superlikes.js';
import { getElement } from '../../utils/dom.js';
import { showModal } from '../modal/modal.js';
import { showErrorToast, showPendingToast, showSuccessToast, showToast } from '../toast/toast.js';
import superlikesShopHbs from './superlikes-shop.hbs';

/** Сколько раз повторить создание, пока ссылки на оплату ещё нет. */
const CREATE_RETRIES = 2;

/** Статус покупки после оплаты проверяется раз в 2 секунды, всего около 30 секунд. */
const CHECK_INTERVAL_MS = 2000;
const CHECK_ATTEMPTS = 15;

const formatMoney = (value: string) => `${Number(value).toLocaleString('ru-RU')} ₽`;

/** Уходим только на защищённый адрес или на свой сайт (так делают моки). */
function isSafeUrl(url: string): boolean {
    const { protocol, origin } = new URL(url, location.origin);
    return protocol === 'https:' || origin === location.origin;
}

function showError(error: unknown, message: string, show: (text: string) => void = showToast) {
    // console.error(message, error);
    if (isNetworkError(error)) showOfflineToast();
    else show(message);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** @returns ID покупки из адреса, на который вернула оплата, или null. */
function readPaymentId(): number | null {
    const id = Number(new URLSearchParams(location.search).get('payment_id'));
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Убирает ID покупки из адреса, чтобы не проверять её после перезагрузки. */
function forgetPayment() {
    history.replaceState(null, '', location.pathname);
}

/**
 * @returns HTML-строка блока покупки суперлайков.
 */
export function superlikesShopTemplate(): string {
    return superlikesShopHbs();
}

/**
 * Включает блок: показывает баланс и продаёт суперлайки.
 *
 * @param root - Блок из {@link superlikesShopTemplate}.
 * @param superlikesBalance - Общий баланс текущей сессии.
 * @returns Очистка при уходе со страницы.
 */
export function initSuperlikesShop(root: HTMLElement, superlikesBalance: SuperlikesBalanceStore) {
    const count = getElement(root, '.superlikes-shop__count');
    const toggle = getElement<HTMLButtonElement>(root, '.superlikes-shop__toggle');
    const popover = getElement(root, '.superlikes-shop__popover');
    const select = getElement<HTMLSelectElement>(root, '.superlikes-shop__quantity');
    const total = getElement(root, '.superlikes-shop__total');
    const buyButton = getElement<HTMLButtonElement>(root, '.superlikes-shop__buy');

    let price: SuperlikesPrice | null = null;
    let isBuying = false;

    function render() {
        total.textContent = price ? formatMoney(price.amount.value) : '...';
        select.disabled = isBuying;
        buyButton.disabled = isBuying || !price;
    }

    function setOpen(isOpen: boolean) {
        if (!isOpen && popover.contains(document.activeElement)) {
            toggle.focus({ preventScroll: true });
        }
        popover.hidden = !isOpen;
        toggle.setAttribute('aria-expanded', String(isOpen));
        if (isOpen) loadPrice();
    }

    async function loadPrice() {
        const quantity = Number(select.value);
        price = null;
        render();

        try {
            const result = await getSuperlikesPrice(quantity);
            // Пока ждали ответ, могли выбрать другое количество.
            if (quantity !== Number(select.value)) return;
            price = result;
            render();
        } catch (error) {
            showError(error, 'Не удалось узнать цену');
        }
    }

    async function createPayment(): Promise<SuperlikesPayment> {
        const quantity = Number(select.value);
        let payment = await createSuperlikesPayment(quantity);

        for (let i = 0; i < CREATE_RETRIES && payment.status === 'creating'; i++) {
            payment = await createSuperlikesPayment(quantity);
        }

        return payment;
    }

    /** @returns Начался ли переход. */
    function goToPayment({ payment_id, confirmation_url }: SuperlikesPayment): boolean {
        // Ссылки нет, если покупка уже завершена: покажем её результат.
        const url = confirmation_url ?? `/profile?payment_id=${payment_id}`;

        if (!isSafeUrl(url)) {
            showErrorToast('Ошибка оплаты');
            return false;
        }

        location.assign(url);
        return true;
    }

    function confirmNewPrice(payment: SuperlikesPayment) {
        showModal({
            title: 'Цена изменилась',
            text: `Теперь это стоит ${formatMoney(payment.amount.value)}. Продолжить?`,
            buttonText: 'Оплатить',
            cancelText: 'Отмена',
            onClose: (answer) => {
                if (answer === 'confirm') goToPayment(payment);
                else loadPrice();
            },
        });
    }

    async function buy() {
        const shownAmount = price?.amount.value;
        isBuying = true;
        render();

        try {
            const payment = await createPayment();
            if (!root.isConnected) return;

            if (payment.status === 'creating') {
                showPendingToast('Платёж ещё создаётся. Попробуйте чуть позже');
            } else if (payment.amount.value !== shownAmount) {
                confirmNewPrice(payment);
            } else if (goToPayment(payment)) {
                // Страница уходит: кнопка остаётся выключенной, чтобы не купить дважды.
                return;
            }
        } catch (error) {
            showError(error, 'Ошибка оплаты', showErrorToast);
        }

        isBuying = false;
        render();
    }

    /** Если вернулись из оплаты, ждёт её результат и сообщает о нём. */
    async function checkPayment() {
        const paymentId = readPaymentId();
        if (!paymentId) return;

        for (let i = 0; i < CHECK_ATTEMPTS && root.isConnected; i++) {
            try {
                const payment = await getSuperlikesPayment(paymentId);
                if (!root.isConnected) return;

                if (payment.status === 'succeeded') {
                    const { balance, balance_version: version } = payment;
                    superlikesBalance.applySuperlikesBalance({ balance, version });
                    showSuccessToast('Суперлайки начислены');
                    return forgetPayment();
                }

                if (payment.status === 'canceled') {
                    showErrorToast('Ошибка оплаты');
                    return forgetPayment();
                }
            } catch (error) {
                // Такой покупки нет: ждать нечего.
                if (error instanceof ApiError && error.status === 404) return forgetPayment();
                // console.error('Не удалось проверить оплату:', error);
            }

            await sleep(CHECK_INTERVAL_MS);
        }

        // ID остаётся в адресе: после перезагрузки страницы проверим ещё раз.
        if (root.isConnected) showPendingToast('Платёж ещё обрабатывается');
    }

    const onToggle = () => setOpen(Boolean(popover.hidden));
    const onOutsideClick = (event: MouseEvent) => {
        if (event.target instanceof Node && !root.contains(event.target)) setOpen(false);
    };
    const onKeydown = (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || popover.hidden) return;
        if (event.target instanceof Element && event.target.closest('dialog[open]')) return;
        setOpen(false);
    };

    // Вернулись из оплаты кнопкой «Назад»: страница восстановлена как была.
    const onPageShow = (event: PageTransitionEvent) => {
        if (!event.persisted) return;
        isBuying = false;
        render();
    };

    toggle.addEventListener('click', onToggle);
    select.addEventListener('change', loadPrice);
    buyButton.addEventListener('click', buy);
    document.addEventListener('click', onOutsideClick);
    document.addEventListener('keydown', onKeydown);
    window.addEventListener('pageshow', onPageShow);

    const unsubscribe = superlikesBalance.subscribeToSuperlikesBalance(({ balance }) => {
        count.textContent = String(balance);
        count.hidden = false;
    });
    superlikesBalance.refreshSuperlikesBalance().catch(() => {
        // console.error('Не удалось загрузить баланс суперлайков:', error);
    });

    checkPayment();

    return () => {
        unsubscribe();
        document.removeEventListener('click', onOutsideClick);
        document.removeEventListener('keydown', onKeydown);
        window.removeEventListener('pageshow', onPageShow);
    };
}
