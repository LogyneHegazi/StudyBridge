import Icon from '../ui/Icon';

// Translate the stored teaching mode into a label students can read.
export function ListingMode({ mode }) {
    if (!mode) return null;

    const onCampus = mode === 'OnCampus';
    return (
        <span className="listing-mode">
            {onCampus ? <Icon name="overview" /> : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
                    <rect x="3" y="4" width="18" height="13" rx="2" />
                    <path d="M12 17v4m-4 0h8" />
                </svg>
            )}
            {onCampus ? 'On Campus' : mode}
        </span>
    );
}

// Derive a small identity marker from the supplied name, including when no name is available.
export function TutorAvatar({ name }) {
    const initials = name?.trim().split(/\s+/).filter(Boolean).slice(0, 2)
        .map(word => Array.from(word)[0]).join('').toLocaleUpperCase();

    return (
        <span className="listing-avatar" aria-hidden="true">
            {initials || <Icon name="user" />}
        </span>
    );
}
