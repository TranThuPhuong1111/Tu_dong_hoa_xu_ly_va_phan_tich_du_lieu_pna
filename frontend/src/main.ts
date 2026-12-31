import { initShell } from './shell';
import { initAuth } from './views/auth';

initShell();
void initAuth(() => {});
