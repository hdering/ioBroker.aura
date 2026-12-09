// „Zugriffsschutz“ as a page of its own (was Layouts › Zugriffsschutz): the named
// PINs apply across layouts — sections, tabs, single widgets, widget controls and
// the alarm keypad — so they are no longer a layout matter.
import { useT } from '../../i18n';
import { ADMIN_PAGE_CLASS, AdminPageTitle, AdminPageSubtitle } from './AdminPageHeader';
import { AccessDetail } from './layouts/manage/AccessDetail';

export function AdminAccess() {
    const t = useT();
    return (
        <div className={ADMIN_PAGE_CLASS}>
            <div className="min-w-0">
                <AdminPageTitle>{t('access.title')}</AdminPageTitle>
                <AdminPageSubtitle>{t('access.subtitle')}</AdminPageSubtitle>
            </div>
            <AccessDetail />
        </div>
    );
}
