import { adminSidebarTemplate } from '../admin-sidebar/admin-sidebar.js';
import adminLayoutHbs from './admin-layout.hbs';

export function renderAdminLayout(root: HTMLElement, email: string): void {
    root.innerHTML = adminLayoutHbs({ sidebar: adminSidebarTemplate(email) });
}
