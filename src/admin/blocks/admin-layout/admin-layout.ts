import { setActiveMenuLink } from '../../../blocks/menu/menu.js';
import { getElement } from '../../../utils/dom.js';
import { adminSidebarTemplate } from '../admin-sidebar/admin-sidebar.js';
import adminLayoutHbs from './admin-layout.hbs';

export function renderAdminLayout(root: HTMLElement, email: string): void {
    root.innerHTML = adminLayoutHbs({ sidebar: adminSidebarTemplate(email) });
    setActiveMenuLink('/admin/configs');
    getElement(root, '.admin-sidebar__menu .menu__link_active').setAttribute(
        'aria-current',
        'page',
    );
}
