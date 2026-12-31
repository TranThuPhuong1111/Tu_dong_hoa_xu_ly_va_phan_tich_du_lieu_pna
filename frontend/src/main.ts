const status = document.querySelector<HTMLElement>('#apiStatus')!;

const ok = await fetch('/api/health')
  .then((res) => res.ok)
  .catch(() => false);
status.textContent = ok ? 'đã kết nối' : 'chưa kết nối';
status.className = `tag ${ok ? 'ok' : 'bad'}`;
