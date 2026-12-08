// Everything about the login, in one file.
// Pages use these functions instead of reading localStorage themselves.

// Reads the saved user from localStorage.
// If anything saved is broken or missing, it clears everything and returns null.
export function getSavedUser() {
  const token = localStorage.getItem('token');
  const savedUser = localStorage.getItem('user');

  // Half a login (only the token, or only the user) counts as logged out
  if (!token || !savedUser) {
    return null;
  }

  try {
    // JSON.parse throws an error if the text is not valid JSON
    const user = JSON.parse(savedUser);

    // A real user from our backend always has an id and a name
    if (!user || typeof user.id !== 'string' || typeof user.name !== 'string') {
      clearLogin();
      return null;
    }

    return user;
  } catch {
    clearLogin();
    return null;
  }
}

// Saves the login after register or log in
export function saveLogin(user, token) {
  localStorage.setItem('token', token);
  localStorage.setItem('user', JSON.stringify(user));
}

// Log out: forget the token, the user and anything else saved in the browser
export function clearLogin() {
  localStorage.clear();
}

// "Bearer <token>": who is asking. Added to every request that needs a login
export function authHeader() {
  const token = localStorage.getItem('token');
  return { Authorization: `Bearer ${token}` };
}

// Call this after every request that needs a login.
// 401 means the token expired or is not valid any more:
// clear everything and send the user to the login page.
// Returns true when that happened, so the page can stop.
export function handleExpiredLogin(response) {
  if (response.status === 401) {
    clearLogin();
    // A full page load: every page forgets the old user's data too
    window.location.href = '/login?expired=true';
    return true;
  }
  return false;
}
