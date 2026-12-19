import { createContext, useContext } from 'react';

// The provider supplies notification state to both the navigation bar and the inbox.
export const NotificationContext = createContext(null);

// Read the nearest notification provider's request helpers and unread count.
export function useNotifications() {
    return useContext(NotificationContext);
}
