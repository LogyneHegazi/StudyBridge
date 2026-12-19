import { matchPath } from 'react-router-dom';

// The sidebar and signed-in home page both read this list of link destinations and icons.
export const navigationGroups = [
    {
        label: 'Learning',
        links: [
            { to: '/', label: 'Overview', icon: 'overview' },
            { to: '/browse-listings', label: 'Browse Listings', icon: 'search' },
            { to: '/my-sessions', label: 'My Sessions', icon: 'calendar' },
            { to: '/my-reviews', label: 'My Reviews', icon: 'star' },
            { to: '/messages', label: 'Messages', icon: 'chat' },
        ],
    },
    {
        label: 'Teaching',
        links: [
            { to: '/create-listing', label: 'Create Listing', icon: 'add' },
            { to: '/my-listings', label: 'My Listings', icon: 'list' },
            { to: '/incoming-requests', label: 'Incoming Requests', icon: 'inbox' },
        ],
    },
    {
        label: 'Account',
        links: [
            { to: '/profile', label: 'Profile', icon: 'user' },
            { to: '/notifications', label: 'Notifications', icon: 'bell' },
        ],
    },
];

const contextualRoutes = [
    { to: '/chat/:sessionRequestId', label: 'Chat' },
    { to: '/tutors/:id', label: 'Tutor Profile' },
    { to: '/review/:sessionId/:tutorId', label: 'Write Review' },
    { to: '/login', label: 'Log in' },
    { to: '/register', label: 'Register' },
];

const titles = [...navigationGroups.flatMap(({ links }) => links), ...contextualRoutes];

// Match the current URL to the title shown in the application header.
export function getPageTitle(pathname) {
    return titles.find(({ to }) => matchPath(to, pathname))?.label ?? 'Study Bridge';
}
