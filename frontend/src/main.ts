import { usingMock } from './api';
import { onJobChange } from './jobs';
import { $, errorMessage, toast } from './lib/dom';
import { initShell } from './shell';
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
onJobChange(renderSideSummary);

initAuth(
  (user) => {
    if (user.role === 'user') loadSupportBadge();
  },
  () => {
    clearImport();
    resetFilter();
    resetExport();
    resetHistory();
    resetSupport();
  },
).catch((error) => toast(errorMessage(error)));
