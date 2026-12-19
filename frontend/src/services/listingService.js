import { handleExpiredLogin } from './auth';

const API_URL = 'http://localhost:3000/api/listings';

// Get authentication token
// Read the current credential for a protected listing request.
const getToken = () => {
    return localStorage.getItem('token');
};

// Common request function
// Share authorization, response parsing and error handling across listing operations.
const sendRequest = async (endpoint, options = {}) => {

    const token = getToken();

    const response = await fetch(`${API_URL}${endpoint}`, {
        ...options,
        headers: {
            'Content-Type': 'application/json',
            ...(token && {
                Authorization: `Bearer ${token}`
            }),
            ...options.headers
        }
    });

    // Token expired: clear the login and go to the login page
    if (handleExpiredLogin(response)) {
        throw new Error('Your session has expired. Please log in again.');
    }

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.message || 'Something went wrong');
    }

    return data;
};

// Create a listing
// POST the completed draft as JSON so the backend can create the listing and its slot IDs.
export const createListing = (listingData) => {
    return sendRequest('', {
        method: 'POST',
        body: JSON.stringify(listingData)
    });
};

// Get tutor's listings
// GET the current tutor’s listings, including inactive offers hidden from students.
export const getMyListings = () => {
    return sendRequest('/my-listings');
};

// Update a listing
// PUT the edited details and slot array at the URL for this listing ID.
export const updateListing = (id, listingData) => {
    return sendRequest(`/${id}`, {
        method: 'PUT',
        body: JSON.stringify(listingData)
    });
};

// Deactivate a listing
// PATCH the visibility flag while keeping existing bookings linked to this listing.
export const deactivateListing = (id) => {
    return sendRequest(`/${id}/deactivate`, {
        method: 'PATCH'
    });
};
// Reactivate a listing
// PATCH the same listing back into the catalog without creating a duplicate.
export const reactivateListing = (id) => {
    return sendRequest(`/${id}/reactivate`, {
        method: 'PATCH'
    });
};

// Delete a listing
// DELETE by ID and let the backend check ownership and booking history.
export const deleteListing = (id) => {
    return sendRequest(`/${id}`, {
        method: 'DELETE'
    });
};