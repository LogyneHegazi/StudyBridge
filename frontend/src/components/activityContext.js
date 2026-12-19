import { createContext, useContext } from 'react';

// Components read the same activity state through this context, even when they are several levels apart.
export const ActivityContext = createContext({
    // These defaults keep counts at zero until a provider supplies the current account data.
    pendingRequests: 0, unreadChats: 0, unreadByRequest: {}, refreshActivity: () => {}
});

// Read shared request and chat counts without passing them through every intermediate component.
export function useActivity() {
    return useContext(ActivityContext);
}
