import { authHeader, handleExpiredLogin } from './auth';

const bookingUrl = 'http://localhost:3000/api/session-requests';

export async function requestMySessions() {
  const response = await fetch(`${bookingUrl}/my-sessions`, { headers: authHeader(), cache: 'no-store' });
  if (handleExpiredLogin(response)) throw new Error('Your session has expired. Please log in again.');
  if (!response.ok) throw new Error('Could not refresh My Sessions.');
  const data = await response.json();
  if (!Array.isArray(data.sessions)) throw new Error('Could not refresh My Sessions.');
  return data;
}

export async function sendBookingMutation(path, method, body) {
  let response;
  let data;
  try {
    response = await fetch(bookingUrl + path, {
      method,
      headers: { ...authHeader(), ...(body && { 'Content-Type': 'application/json' }) },
      body: body ? JSON.stringify(body) : undefined
    });
    if (handleExpiredLogin(response)) {
      throw new Error('Your session has expired. Please log in again.');
    }
    data = await response.json();
  } catch {
    return { uncertain: true };
  }
  if ([502, 503, 504].includes(response.status) || (response.ok && !data?.sessionRequest)) {
    return { uncertain: true };
  }
  if (!response.ok) throw new Error(data?.message || 'Could not update the booking.');
  return { data };
}
