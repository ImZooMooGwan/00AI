// Only called behind the hosted site's authenticated dispatcher. These headers
// have no authority on the public portal, which never serves protected pages.
export function identity(request) {
  const id = request.headers.get('oai-authenticated-user-id');
  const email = request.headers.get('oai-authenticated-user-email');
  if (!id || !email) return { status: 401 };
  // The exact ASCII domain is mandatory. Do not accept suffix or subdomain matches.
  if (!/^[A-Za-z0-9_+-]+(?:\.[A-Za-z0-9_+-]+)*@korea\.kr$/i.test(email) ||
      email.indexOf('@') > 64) return { status: 403 };
  return { status: 200, label: email[0] + '•••@korea.kr' };
}

export function loginPath(path) {
  const target = path === '/draw/admin' ? '/draw/admin' : '/draw/work';
  return '/signin-with-chatgpt?return_to=' + encodeURIComponent(target);
}
