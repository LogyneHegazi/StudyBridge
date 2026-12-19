// Each string gives SVG drawing instructions for a named icon used by the interface.
const paths = {
    brand: 'M3 5a5 5 0 0 1 4-1l5 2 5-2a5 5 0 0 1 4 1v14a5 5 0 0 0-4-1l-5 2-5-2a5 5 0 0 0-4 1z M12 6v14',
    overview: 'M3 10l9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 21v-7h6v7',
    search: 'M15.5 15.5 21 21 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z',
    calendar: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z M7 3v4m10-4v4M3 10h18',
    star: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z',
    add: 'M12 5v14M5 12h14',
    list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
    inbox: 'M3 13l3-8h12l3 8v6H3z M3 13h5l2 3h4l2-3h5',
    user: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1',
    bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
    logout: 'M10 4H5v16h5m4-12 4 4-4 4m-5-4h12',
    menu: 'M4 6h16M4 12h16M4 18h16',
    close: 'm6 6 12 12M18 6 6 18',
    check: 'm5 12 4 4L19 6',
    arrowLeft: 'M20 12H4m6-6-6 6 6 6',
    clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM12 6v6l4 2',
    chat: 'M21 12a8 8 0 0 1-11.5 7.2L4 20l1-4.5A8 8 0 1 1 21 12z',
    send: 'm22 2-7 20-4-9-9-4 20-7zM22 2 11 13',
};

// Select the drawing by name so pages can reuse a consistent set of symbols.
export default function Icon({ name }) {
    return (
        <svg className="ui-icon" viewBox="0 0 24 24" width="20" height="20" fill="none"
            stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
            aria-hidden="true" focusable="false">
            <path d={paths[name]} />
        </svg>
    );
}
