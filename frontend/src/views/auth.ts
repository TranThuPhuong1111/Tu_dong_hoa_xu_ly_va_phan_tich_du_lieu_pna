import { api, usingMock } from '../api';
import { resetMockAccounts } from '../api/mock-auth';
import { SESSION_EXPIRED } from '../api/http';
import type { User } from '../api/types';
import { $, $$, errorMessage, toast } from '../lib/dom';
import { closeDialogs, enterApp, openDialog } from '../shell';

const MIN_PASSWORD = 6;
const isEmail = (value: string): boolean => /^\S+@\S+\.\S+$/.test(value);
const input = (selector: string) => $<HTMLInputElement>(selector);

/** Runs one request at a time per button, so a double click cannot submit twice. */
async function submit(
  button: HTMLButtonElement,
  request: () => Promise<void>,
  onError: (message: string) => void,
): Promise<void> {
  if (button.disabled) return;
  button.disabled = true;
  try {
    await request();
  } catch (error) {
    onError(errorMessage(error));
  } finally {
    button.disabled = false;
  }
}

function openModal(id: string): void {
  const modal = $(`#${id}`);
  modal.querySelector('form')!.reset();
  modal.querySelectorAll('.err').forEach((el) => (el.textContent = ''));
  openDialog(id);
  modal.querySelector('input')!.focus();
}

function initModals(): void {
  $$('[data-modal]').forEach((el) => (el.onclick = () => openModal(el.dataset.modal!)));
  $$('.modal').forEach((modal) => {
    modal.onclick = (e) => {
      if (e.target === modal || (e.target as Element).closest('[data-close]')) closeDialogs();
    };
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDialogs();
  });
}

/** The demo accounts exist only in the mock. */
function initDemoBox(): void {
  $('.demo').hidden = false;
  $$('[data-fill]').forEach((el) => {
    el.onclick = () => {
      input('#lgEmail').value = el.dataset.fill!;
      input('#lgPass').value = 'demo123';
    };
  });
  $('#resetDemo').onclick = () => {
    if (!confirm('Xóa toàn bộ dữ liệu demo và tạo lại từ đầu?')) return;
    resetMockAccounts();
    toast('Đã đặt lại dữ liệu demo');
  };
}

function initLogin(onLogin: (user: User) => void): void {
  const passwordError = (message: string): void => {
    $('#passErr').textContent = message;
    $('#fPass').classList.toggle('bad', !!message);
  };
  $('#pwEye').onclick = () => {
    const field = input('#lgPass');
    field.type = field.type === 'password' ? 'text' : 'password';
    $('#pwEye').setAttribute(
      'aria-label',
      field.type === 'password' ? 'Hiện mật khẩu' : 'Ẩn mật khẩu',
    );
  };
  if (usingMock) initDemoBox();

  $('#loginForm').onsubmit = (e) => {
    e.preventDefault();
    const identifier = input('#lgEmail').value.trim();
    const password = input('#lgPass').value;
    $('#fEmail').classList.toggle('bad', !identifier);
    passwordError('');
    if (!identifier) return;
    if (!password) return passwordError('Vui lòng nhập mật khẩu.');
    void submit(
      $<HTMLButtonElement>('#loginForm [type=submit]'),
      async () => {
        const remember = input('#remember').checked;
        onLogin(await api.login({ identifier, password, remember }));
      },
      passwordError,
    );
  };
  $('#googleBtn').onclick = () =>
    void submit(
      $<HTMLButtonElement>('#googleBtn'),
      async () => {
        const user = await api.loginWithGoogle();
        toast(`Demo: đăng nhập Google bằng ${user.email}`);
        onLogin(user);
      },
      toast,
    );
}

function initRegister(onLogin: (user: User) => void): void {
  $('#mRegister form').onsubmit = (e) => {
    e.preventDefault();
    const name = input('#rgName').value.trim();
    const email = input('#rgEmail').value.trim();
    const password = input('#rgPass').value;
    const error = !name
      ? 'Nhập họ tên.'
      : !isEmail(email)
        ? 'Email không hợp lệ.'
        : password.length < MIN_PASSWORD
          ? `Mật khẩu tối thiểu ${MIN_PASSWORD} ký tự.`
          : '';
    $('#rgErr').textContent = error;
    if (error) return;
    void submit(
      $<HTMLButtonElement>('#rgSend'),
      async () => {
        const user = await api.register({ name, email, password });
        closeDialogs();
        onLogin(user);
      },
      (message) => ($('#rgErr').textContent = message),
    );
  };
}

function initForgotAndReset(): void {
  $('#mForgot form').onsubmit = (e) => {
    e.preventDefault();
    const email = input('#fgEmail').value.trim();
    $('#fgErr').textContent = isEmail(email) ? '' : 'Email không hợp lệ.';
    if (!isEmail(email)) return;
    void submit(
      $<HTMLButtonElement>('#fgSend'),
      async () => {
        await api.forgotPassword({ email });
        closeDialogs();
        toast('Đã gửi link đặt lại mật khẩu (nếu email tồn tại)');
      },
      (message) => ($('#fgErr').textContent = message),
    );
  };

  const token = new URLSearchParams(location.search).get('reset');
  if (!token) return;
  // Drop the token from the address bar and the browser history right away.
  history.replaceState(null, '', location.pathname);
  openModal('mReset');
  $('#mReset form').onsubmit = (e) => {
    e.preventDefault();
    const password = input('#rsPass').value;
    const error =
      password.length < MIN_PASSWORD
        ? `Mật khẩu tối thiểu ${MIN_PASSWORD} ký tự.`
        : password !== input('#rsPass2').value
          ? 'Hai mật khẩu không khớp.'
          : '';
    $('#rsErr').textContent = error;
    if (error) return;
    void submit(
      $<HTMLButtonElement>('#rsSend'),
      async () => {
        await api.resetPassword({ token, password });
        closeDialogs();
        toast('Đã đổi mật khẩu. Hãy đăng nhập bằng mật khẩu mới.');
      },
      (message) => ($('#rsErr').textContent = message),
    );
  };
}

/** `onLogin` runs once the user is known. `onLogout` clears whatever they left on screen. */
export async function initAuth(onLogin: (user: User) => void, onLogout: () => void): Promise<void> {
  const enter = (user: User): void => {
    enterApp(user);
    onLogin(user);
  };
  const leave = (): void => {
    document.body.classList.add('auth');
    input('#lgPass').value = '';
    closeDialogs();
    onLogout();
  };
  initModals();
  initLogin(enter);
  initRegister(enter);

  $('#logout').onclick = () =>
    void submit(
      $<HTMLButtonElement>('#logout'),
      async () => {
        await api.logout();
        leave();
      },
      toast,
    );
  window.addEventListener(SESSION_EXPIRED, () => {
    if (document.body.classList.contains('auth')) return;
    leave();
    toast('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
  });

  // A reset link must work even when someone is still logged in on this browser.
  const resetting = new URLSearchParams(location.search).has('reset');
  initForgotAndReset();
  if (resetting) return api.logout();
  const user = await api.me();
  if (user) enter(user);
}
