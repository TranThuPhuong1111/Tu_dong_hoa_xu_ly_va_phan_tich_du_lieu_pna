import { initShell } from './shell';
import { errorMessage, toast } from './lib/dom';
import { initAuth } from './views/auth';

initShell();
initAuth(() => {}).catch((error) => toast(errorMessage(error)));
