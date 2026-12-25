import { animateUnreadIncrease } from '../counter/counter.js';
import menuHbs from './menu.hbs';

export interface MenuItem {
    href: string;
    text: string;
    shortText?: string;
    icon: string;
    counter?: number;
    disabled?: boolean;
}

/**
 * @param {{href: string, text: string, icon: string, counter?: number, disabled?: boolean}[]} items
 * @param {string} [mix]
 * @returns {string}
 */
export function menuTemplate(items: MenuItem[], mix: string = ''): string {
    return menuHbs({ items, mix });
}

export function setMenuItemCounter(menu: HTMLElement, route: string, counter: number) {
    const link = menu.querySelector(`.menu__link[href="${CSS.escape(route)}"]`);
    if (!link) return;

    const badge = link.querySelector<HTMLElement>('.menu__counter');
    if (!badge) return;

    const previous = Number(badge.textContent);
    badge.textContent = String(counter);
    badge.hidden = counter === 0;
    if (counter > previous) animateUnreadIncrease(badge);
}

/**
 * Словарь страниц, для которых нужно подсветить в меню не их собственный раздел, а какой-то другой.
 * Формат словаря: Префикс страницы -> href пункта меню.
 */
const MENU_PATH_ALIASES: Record<string, string> = { '/profile/': '/matches' };

/**
 * Подсвечивает пункт меню текущей страницы, включая вложенные пути.
 *
 * @param {string} pathname
 */
export function setActiveMenuLink(pathname: string) {
    const current =
        Object.entries(MENU_PATH_ALIASES).find(([prefix]) => pathname.startsWith(prefix))?.[1] ??
        pathname;

    document.querySelectorAll('.menu__link').forEach((link) => {
        const href: string | null = link.getAttribute('href');
        const isActive = href === current || (href !== '/' && current.startsWith(`${href}/`));

        link.classList.toggle('menu__link_active', isActive);
    });
}
