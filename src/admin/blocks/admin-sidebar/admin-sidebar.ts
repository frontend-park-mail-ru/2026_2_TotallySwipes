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
            {
                href: '/admin/reports',
                text: 'Жалобы',
                icon: '<span class="admin-sidebar__icon admin-sidebar__icon_reports" aria-hidden="true"></span>',
            },
        ],
        'admin-sidebar__menu',
    );

    return adminSidebarHbs({ email, menu });
}
