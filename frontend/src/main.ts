import { initShell } from './shell';
import { errorMessage, toast } from './lib/dom';
import { initAuth } from './views/auth';
import { clearImport, initImport } from './views/import';

initShell();
initImport();
initAuth(clearImport).catch((error) => toast(errorMessage(error)));
