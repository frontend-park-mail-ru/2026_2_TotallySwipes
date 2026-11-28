import { menuTemplate } from '../../../blocks/menu/menu.js';
import adminSidebarHbs from './admin-sidebar.hbs';

export function adminSidebarTemplate(email: string): string {
    const menu = menuTemplate(
        [
            {
                href: '/admin/configs',
                text: 'Настройки',
                icon: '<span class="admin-sidebar__icon" aria-hidden="true"></span>',
            },
        ],
        'admin-sidebar__menu',
    );

    return adminSidebarHbs({ email, menu });
}
