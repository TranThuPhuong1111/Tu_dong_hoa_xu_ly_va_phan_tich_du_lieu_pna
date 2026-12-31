import { usingMock } from './api';
import { onJobChange } from './jobs';
import { $, errorMessage, toast } from './lib/dom';
import { initShell } from './shell';
import { initAdminAudit } from './views/admin/audit';
import { initAdminFiles, resetAdminFiles } from './views/admin/files';
import { initAdminOverview, resetAdminOverview } from './views/admin/overview';
import { initAdminTickets, resetAdminTickets } from './views/admin/tickets';
import { initAdminUsers, resetAdminUsers, setCurrentAdmin } from './views/admin/users';
import { initAnalysis, resetFilter } from './views/analysis';
import { initAuth } from './views/auth';
import { initClean } from './views/clean';
import { initExport, resetExport } from './views/export';
import { initHistory, refreshHistory, resetHistory } from './views/history';
import { clearImport, initImport, renderSideSummary } from './views/import';
import { initSupport, loadSupportBadge, resetSupport } from './views/support';

$('#mockNote').style.display = usingMock ? 'flex' : 'none';
initShell();
initImport();
initClean();
initAnalysis();
initExport(refreshHistory);
initHistory();
initSupport();
initAdminOverview();
initAdminUsers();
initAdminFiles();
initAdminTickets();
initAdminAudit();
onJobChange(renderSideSummary);

initAuth(
  (user) => {
    if (user.role === 'user') loadSupportBadge();
    else setCurrentAdmin(user);
  },
  () => {
    clearImport();
    resetFilter();
    resetExport();
    resetHistory();
    resetSupport();
    resetAdminOverview();
    resetAdminUsers();
    resetAdminFiles();
    resetAdminTickets();
  },
).catch((error) => toast(errorMessage(error)));
