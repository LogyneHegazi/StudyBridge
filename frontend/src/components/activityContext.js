import { createContext, useContext } from 'react';

export const ActivityContext = createContext({
    pendingRequests: 0, unreadChats: 0, unreadByRequest: {}, refreshActivity: () => {}
});

export function useActivity() {
    return useContext(ActivityContext);
}
